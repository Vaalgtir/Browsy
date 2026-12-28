import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { BrowserWindow, dialog, nativeImage, session, webContents, type WebContents } from 'electron'
import type { BrowserAction, DialogSpec, ImportOptions, ImportResult, ImportSource, ImportSourceId, OverlayAction, UiEvent } from '../shared/ipc'
import { describeExtensionAccess } from '../shared/extensionPermissions'
import { archiveTab, getSpace, type Id, type LinkDestination, type PersistedState, type TabLocation, type TabRecord, tabsToArchive } from '../shared/model'
import { hasArcData, previewArcImport, readArcData } from './arcImport'
import { Browser } from './Browser'
import { installChromeIdentity } from './chromeIdentity'
import { commandInfos } from './commands'
import { answerDialog, openDialog } from './dialogs'
import { Downloads } from './downloads'
import { loadUi } from './floating'
import { History } from './history'
import { LittleWindow } from './LittleWindow'
import { buildMenu } from './menu'
import { installPermissionHandler, setPermissionPrompter } from './permissions'
import { installCompatPreload, Profiles, type ExtensionInstallRequest, type ProfileContext } from './profiles'
import { resetAndRelaunch } from './reset'
import { ScreenTime } from './ScreenTime'
import { ScreenTimeTracker } from './screenTimeTracker'
import { StateStore } from './store'
import { Updater } from './updater'
import { discardPendingRestorations, flushRestorableState } from './windowRestoration'

const ARCHIVE_CHECK_MS = 5 * 60 * 1000
const MAX_CLOSED = 30
const ARC_APP = '/Applications/Arc.app'

export interface ClosedTab {
  record: TabRecord
  location: TabLocation
}

/**
 * L'application : état partagé (Spaces, onglets, réglages), profils, historique,
 * téléchargements, et les fenêtres. Chaque fenêtre (Browser) affiche un Space.
 */
export class App {
  readonly store = new StateStore()
  readonly state: PersistedState
  readonly history = new History()
  readonly screenTime = new ScreenTime()
  private readonly screenTimeTracker: ScreenTimeTracker
  readonly downloads: Downloads
  readonly closed: ClosedTab[] = []
  readonly windows = new Set<Browser>()
  readonly littles = new Set<LittleWindow>()
  readonly updater: Updater
  private readonly profiles: Profiles
  private readonly loaded = new Map<Id, ProfileContext>()
  private lastFocused: Browser | null = null
  private settingsWindow: BrowserWindow | null = null
  private onboardingWindow: BrowserWindow | null = null
  private privateCount = 0
  private changePending = false

  constructor() {
    this.state = this.store.load()
    this.downloads = new Downloads(
      () => this.changed(),
      (source) => {
        const browser = source && this.windowFor(source)
        if (browser) void browser.flyDownload(source)
      },
    )
    this.updater = new Updater(
      () => this.changed(),
      () => this.state.settings.autoUpdateCheck,
    )
    this.profiles = new Profiles((profileId) => ({
      createTab: async (details) => {
        const browser = this.windowForProfile(profileId)
        const id = await browser.newTab(details.url, { background: details.active === false, profileId })
        return [browser.viewOf(id)!.webContents, browser.win]
      },
      selectTab: (wc) => this.withTab(wc, (browser, id) => browser.selectTab(id)),
      removeTab: (wc) => this.withTab(wc, (browser, id) => browser.closeTab(id)),
      createWindow: async (details) => {
        const browser = this.newWindow()
        const urls = Array.isArray(details.url) ? details.url : details.url ? [details.url] : []
        for (const url of urls) await browser.newTab(url, { profileId })
        return browser.win
      },
    }), (request) => this.confirmExtensionInstall(request))
    // Demandes d'autorisation : pop-up intégré dans la fenêtre qui affiche la page.
    setPermissionPrompter((wc, prompt) => {
      for (const browser of this.windows) {
        const id = browser.tabIdOf(wc)
        if (id) return browser.askPermission(id, wc, prompt)
      }
      return null
    })
    setInterval(() => this.archiveStale(), ARCHIVE_CHECK_MS)
    this.screenTimeTracker = new ScreenTimeTracker(
      this.screenTime,
      () => [...this.windows, ...this.littles].flatMap((window) => window.trackedPages()),
      () => this.checkScreenTime(),
    )
  }

  async start(): Promise<Browser> {
    this.archiveStale()
    this.rebuildMenu()
    const browser = this.newWindow({ spaceId: this.state.activeSpaceId })
    discardPendingRestorations()
    await browser.restore()
    if (!this.state.settings.arcImport && hasArcData()) setTimeout(() => browser.offerArcImport(), 800)
    // Premier lancement d'une nouvelle version : pop-up des nouveautés, puis vérifications périodiques.
    this.updater.announceUpdate(this.state.settings.lastSeenVersion)
    if (this.state.settings.lastSeenVersion !== this.updater.state.current) {
      this.state.settings.lastSeenVersion = this.updater.state.current
      this.changed()
    }
    this.updater.start()
    this.screenTimeTracker.start()
    return browser
  }

  flush(): void {
    flushRestorableState()
    this.store.saveNow(this.state)
    this.history.close()
    this.screenTimeTracker.stop()
    this.screenTime.close()
  }

  // ── Fenêtres ────────────────────────────────────────────────────────────

  get windowCount(): number {
    return this.windows.size
  }

  newWindow(options: { private?: boolean; spaceId?: Id } = {}): Browser {
    const browser = new Browser(this, { private: options.private ?? false, privateIndex: options.private ? ++this.privateCount : 0, spaceId: options.spaceId })
    this.windows.add(browser)
    browser.win.on('focus', () => {
      this.lastFocused = browser
    })
    browser.win.on('closed', () => {
      this.windows.delete(browser)
      if (this.lastFocused === browser) this.lastFocused = null
    })
    this.lastFocused = browser
    return browser
  }

  /** Fenêtre active (ou la dernière utilisée), hors navigation privée si possible. */
  focused(): Browser | undefined {
    const focusedWin = BrowserWindow.getFocusedWindow()
    const byFocus = [...this.windows].find((b) => b.win === focusedWin)
    return byFocus ?? this.lastFocused ?? [...this.windows].find((b) => !b.isPrivate) ?? [...this.windows][0]
  }

  /** Dernière fenêtre normale (pour ouvrir un lien), créée au besoin. */
  mainWindow(): Browser {
    const focused = this.focused()
    if (focused && !focused.isPrivate) return focused
    return [...this.windows].find((b) => !b.isPrivate) ?? this.newWindow()
  }

  /** Fenêtre qui affiche ce Space, sinon la dernière fenêtre normale. */
  windowForSpace(spaceId: Id): Browser {
    const main = this.mainWindow()
    if (main.spaceId === spaceId) return main
    return [...this.windows].find((b) => !b.isPrivate && b.spaceId === spaceId) ?? main
  }

  private windowForProfile(profileId: Id): Browser {
    const focused = this.focused()
    if (focused && !focused.isPrivate && focused.space.profileId === profileId) return focused
    return [...this.windows].find((b) => !b.isPrivate && b.space.profileId === profileId) ?? this.mainWindow()
  }

  /** Fenêtre propriétaire d'une vue d'interface (sidebar, overlay…) ou d'un onglet. */
  windowFor(wc: WebContents): Browser | undefined {
    return [...this.windows].find((b) => b.ownsUi(wc) || b.tabIdOf(wc))
  }

  private withTab(wc: WebContents, fn: (browser: Browser, id: Id) => void): void {
    for (const browser of this.windows) {
      const id = browser.tabIdOf(wc)
      if (id) return fn(browser, id)
    }
  }

  /** Fenêtre qui affiche actuellement la vue d'un onglet. */
  ownerOf(tabId: Id): Browser | undefined {
    return [...this.windows].find((b) => b.hasView(tabId))
  }

  // ── Mini-fenêtres (Little Arc) ──────────────────────────────────────────

  openLittle(url?: string, profileId?: Id): LittleWindow {
    const little = new LittleWindow(this, url ?? 'https://www.google.com/', profileId ?? this.mainWindow().space.profileId)
    this.littles.add(little)
    little.win.on('closed', () => this.littles.delete(little))
    return little
  }

  /** Lien venu d'une autre application : Air Traffic Control décide où l'ouvrir. */
  async openExternalUrl(url: string): Promise<void> {
    // Fichier du Mac : toujours en mini-fenêtre, les règles de routage visent des sites.
    if (url.startsWith('file:')) {
      this.openLittle(url)
      return
    }
    const destination = this.routeFor(url)
    if (destination.kind === 'littleArc') {
      this.openLittle(url)
      return
    }
    let browser = this.mainWindow()
    if (destination.kind === 'space' && getSpace(this.state, destination.spaceId)) {
      browser = this.windowForSpace(destination.spaceId)
      if (browser.spaceId !== destination.spaceId) await browser.selectSpace(destination.spaceId)
    }
    browser.win.show()
    browser.win.focus()
    await browser.newTab(url)
  }

  routeFor(url: string): LinkDestination {
    let host = ''
    try {
      host = new URL(url).hostname.replace(/^www\./, '')
    } catch {
      /* URL invalide : destination par défaut */
    }
    for (const rule of this.state.settings.linkRules) {
      const value = rule.match.value.trim().toLowerCase()
      if (!value) continue
      const matches =
        rule.match.kind === 'contains' ? url.toLowerCase().includes(value) : host === value.replace(/^www\./, '') || host.endsWith(`.${value}`)
      if (matches) return rule.destination
    }
    return this.state.settings.defaultLinkDestination
  }

  // ── Profils ─────────────────────────────────────────────────────────────

  async profile(profileId: Id): Promise<ProfileContext> {
    const loaded = this.loaded.get(profileId)
    if (loaded) return loaded
    const context = await this.profiles.get(profileId)
    this.loaded.set(profileId, context)
    this.downloads.watch(context.session)
    return context
  }

  /** Session éphémère d'une fenêtre de navigation privée (ni extensions, ni historique). */
  privateProfile(index: number): ProfileContext {
    const id = `private-${index}`
    const ses = session.fromPartition(id)
    installChromeIdentity(ses)
    installCompatPreload(ses)
    installPermissionHandler(ses)
    this.downloads.watch(ses)
    return { id, session: ses }
  }

  // ── État partagé ────────────────────────────────────────────────────────

  /** L'état partagé a changé : sauvegarde et notification de toutes les fenêtres. */
  changed(): void {
    if (this.changePending) return
    this.changePending = true
    setImmediate(() => {
      this.changePending = false
      this.store.scheduleSave(this.state)
      for (const browser of this.windows) browser.broadcast()
      for (const little of this.littles) little.broadcast()
      const reference = this.mainWindowIfAny()
      for (const win of [this.settingsWindow, this.onboardingWindow]) {
        if (win && !win.isDestroyed() && reference) win.webContents.send('ui:state', reference.uiState())
      }
    })
  }

  /** Bloque ou débloque les pages selon les limites de temps d'écran, dans toutes les fenêtres. */
  checkScreenTime(): void {
    for (const browser of this.windows) browser.syncBlocks()
    for (const little of this.littles) little.syncBlock()
  }

  private mainWindowIfAny(): Browser | undefined {
    return [...this.windows].find((b) => !b.isPrivate)
  }

  pushClosed(closed: ClosedTab): void {
    this.closed.unshift(closed)
    this.closed.length = Math.min(this.closed.length, MAX_CLOSED)
  }

  private archiveStale(): void {
    const stale = tabsToArchive(this.state)
    for (const id of stale) {
      this.ownerOf(id)?.destroyView(id)
      archiveTab(this.state, id)
    }
    if (stale.length) this.changed()
  }

  rebuildMenu(): void {
    buildMenu(() => this.focused(), this.state.settings.shortcuts, {
      openSettings: () => this.openSettings(),
      checkUpdates: () => void this.checkUpdatesFromMenu(),
      isBrowserWindow: (win) => [...this.windows].some((b) => b.win === win),
    })
  }

  // ── Mises à jour ────────────────────────────────────────────────────────

  /**
   * Menu « Rechercher les mises à jour… » (Browsy et Chromium) : la pop-up si une version de Browsy existe,
   * sinon un message, qui signale aussi un Chromium en retard (sa pop-up réapparaît).
   */
  async checkUpdatesFromMenu(): Promise<void> {
    const state = await this.updater.check()
    const { chromium } = state
    if (chromium.upgrade) chromium.dismissed = false
    if (state.status === 'available' && !state.error) {
      state.dismissed = false
      this.changed()
      return
    }
    this.changed()
    const embedded = `Chromium ${chromium.current} (Electron ${chromium.electron})`
    const chromiumLine = chromium.upgrade
      ? `${embedded} : Electron ${chromium.upgrade.electron} embarque Chromium ${chromium.upgrade.chrome}, plus récent.`
      : chromium.error ?? `${embedded} : à jour.`
    const ok = [{ label: 'OK', kind: 'primary' as const }]
    const spec: DialogSpec =
      state.status === 'up-to-date'
        ? chromium.upgrade
          ? { icon: 'warning', title: 'Browsy est à jour, mais pas son Chromium', detail: `Version ${state.current}, la plus récente.\n${chromiumLine}`, buttons: ok, cancelIndex: 0 }
          : { icon: 'check', title: 'Browsy est à jour', detail: `Version ${state.current}, la plus récente.\n${chromiumLine}`, buttons: ok, cancelIndex: 0 }
        : { icon: 'warning', title: 'Recherche de mises à jour impossible', detail: `${state.error ?? ''}\n${chromiumLine}`.trim(), buttons: ok, cancelIndex: 0 }
    await this.showDialog(spec)
  }

  /** Installation depuis le Web Store : annonce les accès de l'extension et attend l'accord, dans la fenêtre du Web Store. */
  private async confirmExtensionInstall({ localizedName, manifest, frame }: ExtensionInstallRequest): Promise<boolean> {
    const access = describeExtensionAccess(manifest)
    const spec: DialogSpec = {
      icon: 'warning',
      title: `Ajouter « ${localizedName || manifest.name || 'cette extension'} » ?`,
      detail: access.length ? `Cette extension pourra :\n${access.map((line) => `• ${line}`).join('\n')}` : "Cette extension ne demande aucun accès sensible.",
      buttons: [{ label: 'Annuler' }, { label: "Ajouter l'extension", kind: 'primary' }],
      cancelIndex: 0,
    }
    const source = webContents.fromFrame(frame)
    const browser = source && this.windowFor(source)
    return (await (browser ? browser.showDialog(spec) : this.showDialog(spec))) === 1
  }

  /**
   * Boîte de dialogue de Browsy, là où l'on se trouve : dans la fenêtre de réglages si elle a le focus,
   * sinon au centre d'une fenêtre de navigation. Dialogue de macOS seulement si aucune fenêtre n'est ouverte.
   */
  async showDialog(spec: DialogSpec): Promise<number> {
    const settings = this.settingsWindow
    if (settings && !settings.isDestroyed() && settings.isFocused()) {
      const wc = settings.webContents
      // Réglages fermés avant la réponse : la boîte est annulée.
      let onClosed = () => {}
      return openDialog(
        spec,
        (request) => {
          onClosed = () => answerDialog(request.id)
          settings.once('closed', onClosed)
          wc.send('ui:dialog', request)
        },
        () => {
          if (settings.isDestroyed()) return
          settings.off('closed', onClosed)
          wc.send('ui:dialog', null)
        },
      )
    }
    const browser = this.focused() ?? this.mainWindowIfAny()
    if (browser) return browser.showDialog(spec)
    const { response } = await dialog.showMessageBox({
      type: spec.icon === 'warning' ? 'warning' : 'info',
      message: spec.title,
      detail: spec.detail,
      buttons: spec.buttons.map((b) => b.label),
      cancelId: spec.cancelIndex,
    })
    return response
  }

  // ── Réglages ────────────────────────────────────────────────────────────

  /** Ouvre les réglages, éventuellement sur une section (« import »…). */
  openSettings(section?: string): void {
    if (this.settingsWindow && !this.settingsWindow.isDestroyed()) {
      if (section) this.settingsWindow.webContents.send('ui:event', { type: 'settings-section', section } satisfies UiEvent)
      this.settingsWindow.show()
      this.settingsWindow.focus()
      return
    }
    const win = new BrowserWindow({
      width: 780,
      height: 600,
      minWidth: 640,
      minHeight: 460,
      title: 'Réglages',
      titleBarStyle: 'hiddenInset',
      vibrancy: 'sidebar',
      visualEffectState: 'followWindow',
      backgroundColor: '#00000000',
      show: false,
      webPreferences: { preload: join(__dirname, '../preload/ui.js'), sandbox: true, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false },
    })
    loadUi(win.webContents, 'settings', section ? { section } : {})
    win.once('ready-to-show', () => win.show())
    win.on('closed', () => {
      this.settingsWindow = null
    })
    this.settingsWindow = win
  }

  /** Fenêtre de réglages ou d'onboarding : elles agissent via la fenêtre principale. */
  isAuxiliaryWindow(wc: WebContents): boolean {
    return this.settingsWindow?.webContents === wc || this.onboardingWindow?.webContents === wc
  }

  // ── Onboarding (premier lancement) ──────────────────────────────────────

  /** Premier lancement avec des données d'Arc : l'import des réglages, dans sa propre fenêtre. */
  openOnboarding(parent: Browser): void {
    if (this.onboardingWindow && !this.onboardingWindow.isDestroyed()) return this.onboardingWindow.focus()
    const width = 620
    const height = 640
    const bounds = parent.win.getBounds()
    const win = new BrowserWindow({
      width,
      height,
      x: Math.round(bounds.x + (bounds.width - width) / 2),
      y: Math.round(bounds.y + Math.max(0, (bounds.height - height) / 2)),
      parent: parent.win,
      resizable: false,
      minimizable: false,
      maximizable: false,
      fullscreenable: false,
      title: 'Bienvenue dans Browsy',
      titleBarStyle: 'hiddenInset',
      backgroundColor: '#00000000',
      show: false,
      webPreferences: { preload: join(__dirname, '../preload/ui.js'), sandbox: true, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false },
    })
    loadUi(win.webContents, 'onboarding')
    win.once('ready-to-show', () => win.show())
    win.on('closed', () => {
      this.onboardingWindow = null
    })
    this.onboardingWindow = win
  }

  /** Fermeture de l'onboarding ; « Ne plus demander » : plus de proposition au lancement. */
  closeOnboarding(decline: boolean): void {
    if (decline && !this.state.settings.arcImport) {
      this.state.settings.arcImport = 'declined'
      this.changed()
    }
    this.onboardingWindow?.close()
  }

  commands() {
    return commandInfos()
  }

  // ── Import depuis un autre navigateur ───────────────────────────────────

  async importSources(): Promise<ImportSource[]> {
    // Pas app.getFileIcon : il fait planter Electron 45 (SIGTRAP) sur macOS. La vignette Quick Look d'une app est son icône.
    const icon = async (path: string) => (existsSync(path) ? (await nativeImage.createThumbnailFromPath(path, { width: 112, height: 112 })).toDataURL() : undefined)
    return [{ id: 'arc', name: 'Arc', available: hasArcData(), icon: await icon(ARC_APP).catch(() => undefined) }]
  }

  importPreview(source: ImportSourceId): ImportResult {
    if (source !== 'arc' || !hasArcData()) return { ok: false, error: "Aucune donnée d'Arc trouvée sur ce Mac." }
    try {
      return { ok: true, counts: previewArcImport(this.state, readArcData()) }
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : String(error) }
    }
  }

  runImport(source: ImportSourceId, options: ImportOptions): Promise<ImportResult> {
    if (source !== 'arc') return Promise.resolve({ ok: false, error: 'Navigateur non pris en charge.' })
    return (this.mainWindowIfAny() ?? this.newWindow()).runArcImport(options)
  }

  // ── Réinitialisation ────────────────────────────────────────────────────

  /** Dernière confirmation (native, hors de portée de la page), puis effacement et relance. */
  async confirmReset(): Promise<boolean> {
    const parent = this.settingsWindow && !this.settingsWindow.isDestroyed() ? this.settingsWindow : undefined
    const options: Electron.MessageBoxOptions = {
      type: 'warning',
      message: 'Réinitialiser Browsy ?',
      detail: 'Spaces, onglets, historique, extensions, connexions aux sites et réglages seront effacés. Browsy redémarrera comme au premier lancement. Impossible de revenir en arrière.',
      buttons: ['Annuler', 'Tout effacer et redémarrer'],
      defaultId: 0,
      cancelId: 0,
    }
    const { response } = parent ? await dialog.showMessageBox(parent, options) : await dialog.showMessageBox(options)
    if (response !== 1) return false
    resetAndRelaunch()
    return true
  }

  /** Actions venues de la fenêtre de réglages : appliquées via la fenêtre principale. */
  async dispatchFromSettings(action: BrowserAction | OverlayAction): Promise<void> {
    if (action.type === 'dialog.answer') return answerDialog(action.id, action.index)
    const browser = this.mainWindowIfAny() ?? this.newWindow()
    await browser.dispatch(action)
  }
}
