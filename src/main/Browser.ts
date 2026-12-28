import { join } from 'node:path'
import { BrowserWindow, Menu, WebContentsView, app as electronApp, clipboard, net, screen, type WebContents } from 'electron'
import QRCode from 'qrcode'
import { closesBeforeTab, focusTargetOf } from '../shared/windowFocus'
import type { BrowserAction, DialogSpec, ExtensionInfo, ImportOptions, ImportResult, LittleAction, OverlayAction, OverlayState, PeekBackdrop, SiteInfo, Suggestion, Toast, UiEvent, UiState } from '../shared/ipc'
import { normalizeForMatch, pickCompletion } from '../shared/autocomplete'
import { updatePopupKind } from '../shared/chromium'
import { CARD_INSET, peekBounds, type Rect } from '../shared/layout'
import { isSignInUrl, startUrlOf } from '../shared/links'
import {
  DEFAULT_PROFILE_ID,
  SPACE_PALETTE,
  addTab,
  archiveTab,
  createFolder,
  createInitialState,
  createSpace,
  createSplit,
  deleteFolder,
  deleteSpace,
  dissolveSplit,
  findFolder,
  getSpace,
  locateTab,
  moveFolder,
  moveTab,
  newId,
  profileOfTab,
  removeTab,
  spaceForProfile,
  splitMembers,
  tabIdsIn,
  tabTitle,
  visibleTabOrder,
  recentTabOrder,
  type Id,
  type PersistedState,
  type Space,
  type TabLocation,
  type TabRecord,
} from '../shared/model'
import { LIMIT_PRESETS, formatDuration, type SiteBlock } from '../shared/screenTime'
import { permissionChoices, sitePermissions, type PermissionDecision, type SitePermission } from '../shared/sitePermissions'
import { SEARCH_ENGINES, hostOf, isDevModeUrl, resolveInput } from '../shared/search'
import type { App } from './App'
import { installArcExtensions } from './arcExtensions'
import { countsOf, hasArcData, importArc, readArcData } from './arcImport'
import { COMMANDS } from './commands'
import { Bubble, FloatingSidebar, FLOATING_MARGIN, loadUi } from './floating'
import { answerDialog, openDialog } from './dialogs'
import { Overlay } from './Overlay'
import { holdPage } from './pageHold'
import { forgetSite, permissionDecisions, setPermission, type PermissionAnswer, type PermissionPrompt } from './permissions'
import { extensionsPathOf, partitionOf, type ProfileContext } from './profiles'
import type { TrackedPage } from './screenTimeTracker'
import { TabViews } from './TabViews'
import { adoptRestorableWindow } from './windowRestoration'

const TOAST_MS = 1800
const TOAST_SIZE = { width: 300, height: 76 }
/** ⌘⇧C répété pendant que « Lien copié » est affiché : la notification devient un QR code, plus durable. */
const QR_TOAST_MS = 10_000
const QR_TOAST_SIZE = { width: 320, height: 348 }
const STATUS_SIZE = { width: 520, height: 34 }
/** Durée du vol de l'icône vers la Library (doit couvrir l'animation de la vue « fly »). */
const FLY_MS = 900
/** Marge autour de la trajectoire : place pour l'icône et la courbe qui monte. */
const FLY_MARGIN = 28
const FLY_ARC = 90
/** Pop-up de mise à jour, en bas à gauche de la page ; sa hauteur suit son contenu (update.fit). */
const UPDATE_WIDTH = 360
const UPDATE_MARGIN = 10
const COLOR_NAMES = ['Bleuet', 'Lilas', 'Rose', 'Pêche', 'Citron', 'Pistache', 'Menthe', 'Ciel', 'Gris', 'Ardoise']

/** Script de page : Picture-in-Picture sur la vidéo en cours de lecture. */
const ENTER_PIP = `(async () => {
  const video = [...document.querySelectorAll('video')].find((v) => !v.paused && !v.ended && v.readyState > 2 && !v.disablePictureInPicture)
  if (video && document.pictureInPictureElement !== video) await video.requestPictureInPicture()
})().catch(() => {})`
const EXIT_PIP = `document.pictureInPictureElement && document.exitPictureInPicture().catch(() => {})`
/** Script de page : lecture/pause du média principal. */
const TOGGLE_MEDIA = `(() => {
  const media = [...document.querySelectorAll('video, audio')]
  const playing = media.find((m) => !m.paused && !m.ended)
  if (playing) { playing.pause(); return false }
  const candidate = media.find((m) => m.currentTime > 0) ?? media[0]
  if (candidate) { candidate.play(); return true }
  return false
})()`

/** Le haut de la fenêtre (sa barre de titre) tombe sur un écran branché. */
function isOnScreen(rect: Rect): boolean {
  const x = rect.x + rect.width / 2
  return screen.getAllDisplays().some(({ workArea: a }) => x >= a.x && x < a.x + a.width && rect.y >= a.y && rect.y < a.y + a.height)
}

export interface BrowserOptions {
  private: boolean
  privateIndex: number
  spaceId?: Id
}

/** Délai avant d'afficher le sélecteur ⌃Tab : un appui bref change d'onglet sans le faire clignoter. */
const TAB_SWITCHER_DELAY_MS = 140
/** Le sélecteur ⌃Tab ne propose que les onglets les plus récents (l'actif compris). */
const TAB_SWITCHER_MAX = 5
/** Largeur des miniatures du sélecteur ⌃Tab (en pixels de l'image). */
const THUMBNAIL_WIDTH = 480

/** Une fenêtre de Browsy : sidebar, pages, overlay. L'état est partagé par l'application. */
export class Browser {
  readonly win: BrowserWindow
  readonly isPrivate: boolean
  /** Fenêtre principale : sa position, sa taille et son plein écran sont retrouvés au lancement. */
  readonly persistsState: boolean
  spaceId: Id
  private readonly ownState: PersistedState | null
  private readonly privateProfile: ProfileContext | null
  private readonly views: TabViews
  private readonly overlay: Overlay
  private readonly floating: FloatingSidebar
  /** L'overlay a eu le focus après la page. */
  private overlayFocused = false
  /** Clic dans la barre latérale depuis que la fenêtre est redevenue active. */
  private sidebarClicked = false
  private readonly toastBubble: Bubble
  private readonly statusBubble: Bubble
  private readonly updateBubble: Bubble
  private readonly flyBubble: Bubble
  private flyRect: Rect = { x: 0, y: 0, width: 0, height: 0 }
  private flyTimer: NodeJS.Timeout | null = null
  private flyId = 0
  private updateHeight = 200
  private sidebarVisible = true
  private devBar = false
  private broadcastPending = false
  private toastTimer: NodeJS.Timeout | null = null
  private toastId = 0
  private toastSize = TOAST_SIZE
  /** URL de la notification « Lien copié » encore affichée (pour reconnaître un second ⌘⇧C). */
  private copiedUrlShown: string | null = null
  /** Parcours ⌃Tab en cours : liste figée au premier appui, surbrillance, sélecteur affiché ou non. */
  private tabCycle: { order: Id[]; index: number; timer: ReturnType<typeof setTimeout>; shown: boolean } | null = null
  /** Dernière image connue de chaque onglet, pour le sélecteur ⌃Tab. */
  private readonly thumbnails = new Map<Id, string>()
  /** Bouton « Contrôles du site » (coordonnées de la fenêtre) : ancre du menu et des popups d'extensions. */
  private siteControlsAnchor: Rect = { x: 200, y: 50, width: 28, height: 28 }
  /** Onglets qui ont joué un média dans cette session (contrôles dans la sidebar). */
  private readonly mediaTabs = new Set<Id>()
  /** Onglets passés en Picture-in-Picture automatique. */
  private readonly pipTabs = new Set<Id>()
  private peek: { view: WebContentsView; profile: ProfileContext; fromId: Id; url: string; backdrop?: PeekBackdrop[] } | null = null
  /** Pages dont le site a atteint sa limite de temps d'écran : masquées, l'interface affiche l'écran de blocage. */
  private blocks = new Map<Id, SiteBlock>()
  private peekBlock: SiteBlock | null = null
  /** Demandes d'autorisation en attente de réponse, affichées une à une quand leur onglet est actif. */
  private permissionRequests: { id: number; tabId: Id; prompt: PermissionPrompt; resolve: (answer: PermissionAnswer) => void }[] = []
  private permissionRequestId = 0
  /** Boîte de dialogue affichée dans l'overlay (id), annulée si un autre menu prend sa place. */
  private dialogShown: number | null = null

  constructor(
    readonly app: App,
    options: BrowserOptions,
  ) {
    this.isPrivate = options.private
    if (this.isPrivate) {
      const state = createInitialState()
      const profile = app.privateProfile(options.privateIndex)
      state.profiles = [{ id: profile.id, name: 'Navigation privée' }]
      state.favorites = { [profile.id]: [] }
      state.spaces[0] = {
        ...state.spaces[0],
        name: 'Navigation privée',
        icon: 'icon:moon',
        profileId: profile.id,
        theme: { colors: ['#3a3a44'], grain: 0.4, appearance: 'dark' },
      }
      state.settings = { ...app.state.settings, archiveAfterHours: 0 }
      this.ownState = state
      this.privateProfile = profile
    } else {
      this.ownState = null
      this.privateProfile = null
    }
    this.spaceId = (options.spaceId && getSpace(this.state, options.spaceId) ? options.spaceId : this.state.spaces[0].id) as Id

    // Une seule fenêtre à la fois est restaurée par macOS (identifiant de restauration unique).
    this.persistsState = !this.isPrivate && ![...app.windows].some((b) => b.persistsState)
    const offset = app.windowCount * 24
    this.win = new BrowserWindow({
      width: 1400,
      height: 900,
      x: offset ? 80 + offset : undefined,
      y: offset ? 60 + offset : undefined,
      minWidth: 700,
      minHeight: 450,
      titleBarStyle: 'hidden',
      trafficLightPosition: { x: 16, y: 17 },
      vibrancy: 'under-window',
      visualEffectState: 'active',
      backgroundColor: '#00000000',
      show: false,
      webPreferences: { preload: join(__dirname, '../preload/ui.js'), sandbox: true, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false },
    })
    if (this.persistsState) {
      // Comme Arc : macOS rend la fenêtre principale dans son espace de bureau (plein écran compris).
      adoptRestorableWindow(this.win, 'browsy-main')
      this.restorePlacement()
    }
    this.views = new TabViews(this.win, {
      onRecordChange: (id, patch) => this.updateRecord(id, patch),
      onVisit: (_id, url, title) => !this.isPrivate && app.history.recordVisit(url, title),
      onLiveChange: () => this.onLiveChange(),
      onOpenTab: (fromId, url, background) => void this.newTab(url, { background, profileId: profileOfTab(this.state, fromId), spaceId: locateTab(this.state, fromId)?.spaceId }),
      onAdoptTab: (fromId, view, profile, url, background) =>
        void this.adoptPage(view, profile, { url, background, spaceId: locateTab(this.state, fromId)?.spaceId }),
      onFoundInPage: (id, matches, activeMatch) => {
        if (this.overlay.current.kind === 'find' && this.overlay.current.tabId === id) this.overlay.set({ kind: 'find', tabId: id, matches, activeMatch })
      },
      onClosedByPage: (id) => this.closeTab(id),
      onHoverLink: (_id, url) => this.showStatus(url),
      onFocusTab: (id) => {
        this.overlayFocused = false
        this.focusPane(id)
      },
      onPageFullscreen: () => this.updateChrome(),
      searchUrl: (q) => SEARCH_ENGINES[this.state.settings.searchEngine].url(q),
      shouldPeek: (id, url) => this.shouldPeek(id, url),
      onPeek: (id, url) => void this.openPeek(url, id),
    })
    this.overlay = new Overlay(this.win, () => this.views.currentLayout().card, (overlay) => this.onOverlayChange(overlay))
    this.floating = new FloatingSidebar(
      this.win,
      () => ({ width: this.state.settings.sidebarWidth, position: this.state.settings.sidebarPosition }),
      () => this.updateChrome(),
    )
    this.toastBubble = new Bubble(this.win, 'toast', () => {
      const { card } = this.views.currentLayout()
      const size = this.toastSize
      return { x: card.x + Math.round((card.width - size.width) / 2), y: card.y + card.height - size.height - 8, ...size }
    })
    this.statusBubble = new Bubble(this.win, 'status', () => {
      const { page } = this.views.currentLayout()
      return { x: page.x, y: page.y + page.height - STATUS_SIZE.height, width: Math.min(STATUS_SIZE.width, page.width), height: STATUS_SIZE.height }
    })
    this.flyBubble = new Bubble(this.win, 'fly', () => this.flyRect)
    this.updateBubble = new Bubble(this.win, 'update', () => {
      const { card } = this.views.currentLayout()
      const height = Math.min(this.updateHeight, card.height)
      return { x: card.x + UPDATE_MARGIN, y: card.y + card.height - height - UPDATE_MARGIN, width: Math.min(UPDATE_WIDTH, card.width), height }
    })

    this.win.on('enter-full-screen', () => this.updateChrome())
    this.win.on('leave-full-screen', () => this.updateChrome())
    this.win.on('resize', () => {
      this.layoutPeek()
      // L'écran de blocage, dessiné par l'interface, suit les bornes de la page.
      if (this.blocks.size || this.peekBlock) this.broadcast()
    })
    this.win.on('blur', () => {
      this.sidebarClicked = false
      this.endTabCycle(false)
    })
    this.win.on('focus', () => this.restoreContentFocus())
    this.overlay.view.webContents.on('focus', () => {
      this.overlayFocused = true
    })
    for (const wc of [this.win.webContents, this.floating.view.webContents]) {
      wc.on('input-event', (_event, input) => {
        if (input.type === 'mouseDown') this.sidebarClicked = true
      })
    }
    this.win.on('closed', () => {
      this.floating.setEnabled(false)
      this.closePeek()
      this.views.destroyAll()
    })
    if (this.persistsState) {
      this.win.on('close', () => {
        app.state.mainWindow = { fullscreen: this.win.isFullScreen(), bounds: this.win.getNormalBounds() }
        // Écriture immédiate : en quittant (Cmd+Q), before-quit a déjà sauvegardé avant cette fermeture.
        app.store.saveNow(app.state)
      })
    }
    this.win.once('ready-to-show', () => {
      this.win.show()
      // Repli si macOS n'a pas restauré le plein écran : il revient alors en fin de bureaux.
      if (this.persistsState && app.state.mainWindow?.fullscreen && !this.win.isFullScreen()) this.win.setFullScreen(true)
    })
    loadUi(this.win.webContents, 'sidebar')
    this.updateChrome()
  }

  /**
   * Taille et position enregistrées par Browsy, celles que macOS restaure n'étant pas fiables
   * (largeur par défaut). En plein écran, elles s'appliquent à la sortie du plein écran.
   */
  private restorePlacement(): void {
    const bounds = this.app.state.mainWindow?.bounds
    if (!bounds || !isOnScreen(bounds)) return
    if (this.win.isFullScreen()) this.win.once('leave-full-screen', () => this.win.setBounds(bounds))
    else this.win.setBounds(bounds)
  }

  /** Réaffiche l'onglet actif du Space (au lancement). */
  async restore(): Promise<void> {
    await this.profile(this.space.profileId)
    if (this.space.activeTabId) await this.selectTab(this.space.activeTabId)
    this.broadcast()
  }

  // ── Accès ───────────────────────────────────────────────────────────────

  get state(): PersistedState {
    return this.ownState ?? this.app.state
  }

  get settings() {
    return this.state.settings
  }

  get space(): Space {
    return getSpace(this.state, this.spaceId) ?? this.state.spaces[0]
  }

  get activeSpaceId(): Id {
    return this.space.id
  }

  get activeTabId(): Id | null {
    return this.space.activeTabId ?? null
  }

  viewOf(id: Id) {
    return this.views.get(id)
  }

  hasView(id: Id): boolean {
    return this.views.has(id)
  }

  tabIdOf(wc: WebContents): Id | undefined {
    return this.views.idOf(wc)
  }

  destroyView(id: Id): void {
    this.views.destroy(id)
  }

  activeWebContents(): WebContents | undefined {
    const id = this.activeTabId
    return id ? this.views.get(id)?.webContents : undefined
  }

  ownsUi(wc: WebContents): boolean {
    return this.uiContents().includes(wc) || wc === this.toastBubble.view.webContents || wc === this.statusBubble.view.webContents
  }

  /** Dev : vues de l'interface (captures automatisées). */
  devViews() {
    return { floating: this.floating, toast: this.toastBubble.view.webContents, overlay: this.overlay.view.webContents, update: this.updateBubble.view.webContents }
  }

  /** Dev : vue de Peek, bornes et rang dans la pile des vues (le dernier est au premier plan). */
  devPeek(): { view: WebContentsView; index: number; count: number } | null {
    if (!this.peek) return null
    const children = this.win.contentView.children
    return { view: this.peek.view, index: children.indexOf(this.peek.view), count: children.length }
  }

  get overlayWebContents(): WebContents {
    return this.overlay.view.webContents
  }

  private async profile(profileId: Id): Promise<ProfileContext> {
    return this.privateProfile ?? this.app.profile(profileId)
  }

  /** L'état a changé : toutes les fenêtres (état partagé) ou celle-ci (navigation privée). */
  private changed(): void {
    if (this.isPrivate) this.broadcast()
    else this.app.changed()
  }

  private resolve(input: string): string {
    return resolveInput(input, this.state.settings.searchEngine)
  }

  // ── État envoyé à l'UI ──────────────────────────────────────────────────

  private devModeActive(): boolean {
    const id = this.activeTabId
    const url = id ? this.state.tabs[id]?.url : undefined
    return !!url && this.views.shown.length <= 1 && isDevModeUrl(url, this.state.settings.devModeHosts)
  }

  uiState(): UiState {
    const live = this.views.live()
    const shown = this.views.shown
    return {
      persisted: this.state,
      spaceId: this.space.id,
      isPrivate: this.isPrivate,
      mediaTabIds: [...this.mediaTabs].filter((id) => live[id] && this.state.tabs[id] && !shown.includes(id)),
      live,
      activeTabId: this.activeTabId,
      shownTabIds: shown,
      sidebarVisible: this.sidebarVisible,
      fullscreen: this.win.isFullScreen(),
      layout: this.views.currentLayout(),
      devMode: this.devModeActive(),
      downloads: this.app.downloads.list(),
      partition: this.privateProfile ? this.privateProfile.id : partitionOf(this.space.profileId),
      update: this.app.updater.state,
      blocked: shown.flatMap((tabId) => {
        const block = this.blocks.get(tabId)
        const view = this.views.get(tabId)
        return block && view ? [{ tabId, block, rect: view.getBounds() }] : []
      }),
      peekBlock: this.peekBlock,
    }
  }

  overlayState(): OverlayState {
    return this.overlay.current
  }

  /**
   * Sur macOS, Electron rend le focus à la vue principale (la barre latérale) dès que la fenêtre redevient
   * active : retour d'une autre app, popup d'extension qui se ferme. La page, elle, se croit alors inactive :
   * elle ne peut plus copier et certaines extensions ne la voient plus. On lui rend le focus, sauf clic dans la barre latérale.
   */
  private restoreContentFocus(): void {
    if (this.sidebarClicked || this.win.isDestroyed() || !this.win.isFocused()) return
    const target = focusTargetOf(this.overlay.current.kind, this.overlayFocused)
    const wc = target === 'overlay' ? this.overlay.view.webContents : target === 'peek' && !this.peekBlock ? this.peek?.view.webContents : null
    if (target === 'page') this.focusPage()
    else if (wc && !wc.isDestroyed()) wc.focus()
    else if (this.peekBlock) this.overlay.view.webContents.focus()
  }

  /** Rend le clavier à la page affichée ; masquée par une limite de temps d'écran, à l'interface qui la remplace. */
  private focusPage(): void {
    const id = this.activeTabId
    const wc = id && this.blocks.has(id) ? this.win.webContents : this.activeWebContents()
    if (wc && !wc.isDestroyed()) wc.focus()
  }

  // ── Temps d'écran ───────────────────────────────────────────────────────

  /** Pages à relever. Peek remplace celles qu'il recouvre ; une fenêtre privée n'est jamais suivie. */
  trackedPages(): TrackedPage[] {
    if (this.isPrivate || this.win.isDestroyed()) return []
    const visible = this.win.isVisible() && !this.win.isMinimized()
    const focused = this.win.isFocused()
    const pages: TrackedPage[] = []
    for (const id of this.views.ids()) {
      const wc = this.views.get(id)?.webContents
      if (!wc || wc.isDestroyed()) continue
      const shown = visible && !this.peek && this.views.shown.includes(id)
      // Onglet caché : seulement s'il peut être en Picture-in-Picture.
      if (!shown && !this.pipTabs.has(id) && !wc.isCurrentlyAudible()) continue
      pages.push({ wc, shown, focused: shown && focused && id === this.activeTabId, favicon: this.state.tabs[id]?.favicon })
    }
    if (this.peek && !this.peek.view.webContents.isDestroyed()) pages.push({ wc: this.peek.view.webContents, shown: visible, focused })
    return pages
  }

  /** Masque les pages dont le site a atteint sa limite et rend les autres, y compris en arrière-plan (leur son se coupe). */
  syncBlocks(): void {
    if (this.isPrivate || this.win.isDestroyed()) return
    const { screenTime } = this.app
    let changed = false
    let activeChanged = false
    const blocks = new Map<Id, SiteBlock>()
    for (const id of this.views.ids()) {
      const view = this.views.get(id)
      if (!view || view.webContents.isDestroyed()) continue
      const block = screenTime.blockFor(view.webContents.getURL() || this.state.tabs[id]?.url || '')
      if (block) blocks.set(id, block)
      if (!holdPage(view, !!block)) continue
      changed = true
      if (id === this.activeTabId) activeChanged = true
    }
    this.blocks = blocks
    const peek = this.peek && !this.peek.view.webContents.isDestroyed() ? this.peek : null
    this.peekBlock = peek && screenTime.blockFor(peek.view.webContents.getURL() || peek.url)
    const peekChanged = !!peek && holdPage(peek.view, !!this.peekBlock)
    if (!changed && !peekChanged) return
    this.broadcast()
    // Le clavier suit ce qui est affiché, sans ramener la fenêtre devant une autre app.
    if (!this.win.isFocused()) return
    if (peekChanged && peek) (this.peekBlock ? this.overlay.view.webContents : peek.view.webContents).focus()
    else if (activeChanged && this.overlay.current.kind === 'hidden') {
      this.sidebarClicked = false
      this.focusPage()
    }
  }

  /** Limites du jour proposées pour le site affiché. */
  private limitMenu(url: string): void {
    const usage = this.app.screenTime.usageFor(url)
    if (!usage) return
    const host = usage.limit?.host ?? hostOf(url)
    const current = usage.limit?.minutes ?? null
    const custom = current !== null && !LIMIT_PRESETS.includes(current) ? [current] : []
    const choice = (label: string, minutes: number | null): Electron.MenuItemConstructorOptions => ({
      label,
      type: 'radio',
      checked: current === minutes,
      click: () => void this.dispatch({ type: 'screenTime.setLimit', host, minutes }),
    })
    Menu.buildFromTemplate([
      { label: `Limite par jour pour ${host}`, enabled: false },
      choice('Aucune limite', null),
      ...[...LIMIT_PRESETS, ...custom].sort((a, b) => a - b).map((minutes) => choice(formatDuration(minutes * 60_000), minutes)),
      { type: 'separator' },
      { label: 'Autre durée…', click: () => this.app.openSettings('screen-time') },
    ]).popup({ window: this.win })
  }

  /** Choix pour une autorisation du site affiché. */
  private permissionMenu(host: string, { key, label, decision: current }: SitePermission): void {
    const choice = (text: string, decision: PermissionDecision | null): Electron.MenuItemConstructorOptions => ({
      label: text,
      type: 'radio',
      checked: current === decision,
      click: () => {
        if (decision === current) return
        void this.dispatch({ type: 'site.permission', key, decision })
        // Une page garde ce qu'elle a déjà obtenu (caméra en cours, par exemple).
        this.showToast(`${label} : ${text.toLowerCase()}`, 'Recharge la page pour appliquer')
      },
    })
    Menu.buildFromTemplate([
      { label: `${label} pour ${host}`, enabled: false },
      ...permissionChoices(key).map(([decision, text]) => choice(text, decision)),
    ]).popup({ window: this.win })
  }

  private uiContents(): WebContents[] {
    return [this.win.webContents, this.floating.view.webContents, this.overlay.view.webContents, this.updateBubble.view.webContents].filter((wc) => !wc.isDestroyed())
  }

  /** Regroupe les mises à jour d'une même frame et notifie l'UI de cette fenêtre. */
  broadcast(): void {
    if (this.broadcastPending || this.win.isDestroyed()) return
    this.broadcastPending = true
    setImmediate(() => {
      this.broadcastPending = false
      if (this.win.isDestroyed()) return
      // La barre du Developer Mode dépend de l'onglet affiché.
      const devBar = this.devModeActive()
      if (devBar !== this.devBar) {
        this.devBar = devBar
        this.views.setLayout({ devBar })
      }
      const state = this.uiState()
      for (const wc of this.uiContents()) wc.send('ui:state', state)
      this.syncUpdateBubble()
    })
  }

  /**
   * Pop-up de mise à jour : version disponible, téléchargement, nouveautés après une mise à jour,
   * ou Chromium en retard sur la dernière release d'Electron. Pas en navigation privée.
   */
  private syncUpdateBubble(): void {
    const shown = !this.isPrivate && updatePopupKind(this.app.updater.state) !== null
    if (shown) this.updateBubble.show()
    else this.updateBubble.hide()
  }

  private onLiveChange(): void {
    for (const [id, live] of Object.entries(this.views.live())) if (live.audible) this.mediaTabs.add(id)
    this.broadcast()
  }

  private onOverlayChange(overlay: OverlayState): void {
    for (const wc of this.uiContents()) wc.send('ui:overlay', overlay)
    if (overlay.kind !== 'peek') this.closePeek(false)
    if (this.dialogShown !== null && (overlay.kind !== 'dialog' || overlay.dialog.id !== this.dialogShown)) answerDialog(this.dialogShown)
    // Un menu se ferme : une demande d'autorisation qui attendait reprend sa place.
    if (overlay.kind === 'hidden') this.showPermissionRequest()
  }

  /** Boîte de dialogue au centre de la fenêtre (à la place d'un dialogue de macOS) : index du bouton choisi. */
  showDialog(spec: DialogSpec): Promise<number> {
    if (this.win.isMinimized()) this.win.restore()
    this.win.focus()
    return openDialog(
      spec,
      (request) => {
        if (this.dialogShown !== null) answerDialog(this.dialogShown)
        this.overlay.set({ kind: 'dialog', dialog: request })
        this.dialogShown = request.id
      },
      (id) => {
        if (this.dialogShown !== id) return
        this.dialogShown = null
        const current = this.overlay.current
        if (current.kind === 'dialog' && current.dialog.id === id) {
          this.overlay.set({ kind: 'hidden' })
          this.focusPage()
        }
      },
    )
  }

  // ── Demandes d'autorisation ─────────────────────────────────────────────

  /** Un site de l'onglet `tabId` demande une permission : pop-up sous la barre d'adresse, réponse à la fermeture. */
  askPermission(tabId: Id, wc: WebContents, prompt: PermissionPrompt): Promise<PermissionAnswer> {
    return new Promise((resolve) => {
      const id = ++this.permissionRequestId
      // La page change ou se ferme avant la réponse : la demande tombe, sans rien mémoriser.
      const drop = () => this.answerPermission(id, { decision: 'deny', rememberIt: false })
      const onNavigate = (details: { isMainFrame: boolean; isSameDocument: boolean }) => {
        if (details.isMainFrame && !details.isSameDocument) drop()
      }
      wc.on('did-start-navigation', onNavigate)
      wc.once('destroyed', drop)
      this.permissionRequests.push({
        id,
        tabId,
        prompt,
        resolve: (answer) => {
          if (!wc.isDestroyed()) {
            wc.off('did-start-navigation', onNavigate)
            wc.off('destroyed', drop)
          }
          resolve(answer)
        },
      })
      this.showPermissionRequest()
    })
  }

  private answerPermission(id: number, answer: PermissionAnswer): void {
    const request = this.permissionRequests.find((r) => r.id === id)
    if (!request) return
    this.permissionRequests = this.permissionRequests.filter((r) => r !== request)
    request.resolve(answer)
    const current = this.overlay.current
    if (current.kind === 'permission' && current.requestId === id) {
      this.overlay.set({ kind: 'hidden' })
      this.focusPage()
    }
  }

  /**
   * Affiche la première demande de l'onglet actif, si aucun autre menu n'occupe l'overlay ;
   * masque le pop-up quand on change d'onglet (il revient au retour sur la page).
   */
  private showPermissionRequest(): void {
    const current = this.overlay.current
    if (current.kind !== 'hidden' && current.kind !== 'permission') return
    const request = this.permissionRequests.find((r) => r.tabId === this.activeTabId)
    if (!request) {
      if (current.kind === 'permission') this.overlay.set({ kind: 'hidden' })
      return
    }
    if (current.kind === 'permission' && current.requestId === request.id) return
    const { host, label, icon } = request.prompt
    this.overlay.set({ kind: 'permission', requestId: request.id, host, label, icon, theme: this.space.theme }, this.permissionAnchor())
  }

  /** Sous le bouton des contrôles du site ; sidebar masquée, en haut à gauche de la page. */
  private permissionAnchor(): Rect {
    if (this.sidebarVisible) return this.siteControlsAnchor
    const { card } = this.views.currentLayout()
    return { x: card.x + 8, y: card.y - 18, width: 28, height: 28 }
  }

  private sendEvent(event: UiEvent): void {
    for (const wc of [this.win.webContents, this.floating.view.webContents]) if (!wc.isDestroyed()) wc.send('ui:event', event)
  }

  /** Mise en page de la fenêtre : sidebar, plein écran, feux tricolores, sidebar flottante. */
  updateChrome(): void {
    if (this.win.isDestroyed()) return
    const { sidebarWidth, sidebarPosition } = this.state.settings
    const fullscreen = this.win.isFullScreen()
    this.devBar = this.devModeActive()
    this.views.setLayout({ sidebarVisible: this.sidebarVisible, sidebarWidth, position: sidebarPosition, fullscreen, devBar: this.devBar })
    // Vidéo en plein écran : ni sidebar flottante ni feux tricolores, quel que soit le réglage de la sidebar.
    const pageFullscreen = this.views.pageFullscreen
    this.floating.setEnabled(!this.sidebarVisible && !pageFullscreen)
    // Feux tricolores : avec la sidebar (fixe ou flottante), comme dans Arc.
    this.win.setWindowButtonVisibility(!pageFullscreen && (this.sidebarVisible || this.floating.isShown))
    this.win.setWindowButtonPosition(this.floating.isShown && sidebarPosition === 'left' ? { x: 16 + FLOATING_MARGIN, y: 17 + CARD_INSET } : { x: 16, y: 17 })
    this.overlay.layout()
    this.layoutPeek()
    this.broadcast()
  }

  // ── Notifications ───────────────────────────────────────────────────────

  showToast(message: string, detail?: string, qr?: string): void {
    const toast: Toast = { id: ++this.toastId, message, detail, qr }
    this.copiedUrlShown = null
    this.toastSize = qr ? QR_TOAST_SIZE : TOAST_SIZE
    this.toastBubble.show()
    const wc = this.toastBubble.view.webContents
    const send = () => wc.send('ui:toast', toast)
    if (wc.isLoading()) wc.once('did-finish-load', send)
    else send()
    if (this.toastTimer) clearTimeout(this.toastTimer)
    this.toastTimer = setTimeout(() => this.hideToast(), qr ? QR_TOAST_MS : TOAST_MS)
  }

  hideToast(): void {
    if (this.toastTimer) clearTimeout(this.toastTimer)
    this.copiedUrlShown = null
    this.toastBubble.view.webContents.send('ui:toast', null)
    // Laisse l'animation de sortie se jouer avant de retirer la vue.
    this.toastTimer = setTimeout(() => this.toastBubble.hide(), 200)
  }

  /**
   * Téléchargement lancé : une icône part du clic dans la page et vole jusqu'au bouton Library.
   * La vue ne couvre que la trajectoire, et seulement le temps du vol (elle intercepte les clics).
   */
  async flyDownload(source: WebContents): Promise<void> {
    if (this.win.isDestroyed() || this.views.pageFullscreen) return
    const from = this.views.downloadOrigin(source)
    if (!from) return
    const to = await this.libraryButtonCenter()
    if (!to || this.win.isDestroyed()) return
    const x = Math.round(Math.min(from.x, to.x) - FLY_MARGIN)
    const y = Math.round(Math.max(0, Math.min(from.y, to.y) - FLY_ARC - FLY_MARGIN))
    this.flyRect = { x, y, width: Math.round(Math.abs(from.x - to.x) + FLY_MARGIN * 2), height: Math.round(Math.max(from.y, to.y) + FLY_MARGIN - y) }
    this.flyBubble.show()
    const wc = this.flyBubble.view.webContents
    const flight = { id: ++this.flyId, from: { x: from.x - x, y: from.y - y }, to: { x: to.x - x, y: to.y - y } }
    if (this.flyTimer) clearTimeout(this.flyTimer)
    // Le compte à rebours part de l'envoi : au premier vol, la vue finit à peine de charger.
    const send = () => {
      wc.send('ui:fly', flight)
      if (this.flyTimer) clearTimeout(this.flyTimer)
      this.flyTimer = setTimeout(() => this.flyBubble.hide(), FLY_MS)
    }
    if (wc.isLoading()) wc.once('did-finish-load', send)
    else send()
  }

  /** Centre du bouton Library, ou le bas du bord de la sidebar quand elle est masquée. */
  private async libraryButtonCenter(): Promise<{ x: number; y: number } | null> {
    const [width, height] = this.win.getContentSize()
    const { sidebarPosition } = this.state.settings
    const edge = { x: sidebarPosition === 'left' ? 8 : width - 8, y: height - 24 }
    if (!this.sidebarVisible) return edge
    const point = (await this.win.webContents
      .executeJavaScript(
        `(() => { const r = document.querySelector('.bottom-bar .library-button')?.getBoundingClientRect(); return r ? { x: r.x + r.width / 2, y: r.y + r.height / 2 } : null })()`,
      )
      .catch(() => null)) as { x: number; y: number } | null
    return point ?? edge
  }

  private showStatus(url: string): void {
    this.statusBubble.view.webContents.send('ui:status', url)
    if (url) this.statusBubble.show()
    else this.statusBubble.hide()
  }

  // ── Onglets ─────────────────────────────────────────────────────────────

  async newTab(url?: string, options: { background?: boolean; profileId?: Id; spaceId?: Id } = {}): Promise<Id> {
    const profileId = options.profileId ?? getSpace(this.state, options.spaceId ?? '')?.profileId ?? this.space.profileId
    const space = spaceForProfile(this.state, profileId, [options.spaceId, this.spaceId]) ?? this.space
    const now = Date.now()
    const record: TabRecord = { id: newId(), url: this.resolve(url ?? ''), title: '', createdAt: now, lastActiveAt: now }
    addTab(this.state, record, space.id)
    this.views.ensure(record.id, record.url, await this.profile(space.profileId))
    if (!options.background) await this.selectTab(record.id)
    else this.changed()
    return record.id
  }

  /** Fait venir dans cette fenêtre la vue d'un onglet affiché ailleurs. */
  private claim(id: Id): void {
    if (this.views.has(id)) return
    const owner = this.app.ownerOf(id)
    if (!owner || owner === this) return
    const entry = owner.views.release(id)
    if (entry) this.views.adopt(id, entry)
    owner.broadcast()
  }

  async selectTab(id: Id): Promise<void> {
    const tab = this.state.tabs[id]
    const location = locateTab(this.state, id)
    if (!tab || !location) return
    // Un onglet d'un autre Space : on bascule sur ce Space (sauf favoris, visibles partout dans le profil).
    if (this.activeTabId && this.activeTabId !== id) void this.captureThumbnail(this.activeTabId)
    if (location.spaceId && location.spaceId !== this.spaceId) this.setSpace(location.spaceId)
    const space = this.space
    space.activeTabId = id
    tab.lastActiveAt = Date.now()
    const profile = await this.profile(location.profileId)
    // Split View : on affiche tous les onglets du groupe, avec le focus sur celui choisi.
    const { split, tabs } = splitMembers(this.state, id)
    for (const memberId of tabs) {
      const member = this.state.tabs[memberId]
      if (!member) continue
      this.claim(memberId)
      this.views.ensure(memberId, startUrlOf(member), profile)
    }
    if (this.overlay.current.kind === 'find') this.closeOverlay()
    // Avant l'affichage : une page au temps écoulé ne doit pas apparaître, même un instant.
    this.syncBlocks()
    this.showTabs(tabs, split?.sizes, id)
    if (this.blocks.has(id)) this.focusPage()
    this.updateChrome()
    this.changed()
    this.showPermissionRequest()
  }

  /** Affiche des onglets, avec Picture-in-Picture automatique pour la vidéo qu'on quitte. */
  private showTabs(ids: Id[], sizes?: number[], focus?: Id): void {
    const leaving = this.views.shown.filter((id) => !ids.includes(id))
    if (this.state.settings.autoPip) {
      for (const id of leaving) {
        const wc = this.views.get(id)?.webContents
        if (wc && wc.isCurrentlyAudible()) {
          void wc.executeJavaScript(ENTER_PIP, true)
          this.pipTabs.add(id)
        }
      }
      for (const id of ids) {
        if (this.pipTabs.delete(id)) void this.views.get(id)?.webContents.executeJavaScript(EXIT_PIP, true)
      }
    }
    this.views.show(ids, sizes, focus)
  }

  /** Clic dans un autre panneau d'un Split View : il devient l'onglet actif. */
  private focusPane(id: Id): void {
    if (!this.views.shown.includes(id) || this.activeTabId === id) return
    this.space.activeTabId = id
    const tab = this.state.tabs[id]
    if (tab) tab.lastActiveAt = Date.now()
    this.changed()
  }

  /**
   * Fermer un onglet épinglé ou favori le décharge (il reste dans la sidebar, revenu à son URL d'origine) ;
   * fermer un onglet du jour le supprime.
   */
  closeTab(id: Id): void {
    const location = locateTab(this.state, id)
    const tab = this.state.tabs[id]
    if (!location || !tab) return
    const space = this.space
    const wasActive = space.activeTabId === id
    const others = this.views.shown.filter((x) => x !== id)
    let next: Id | undefined
    if (wasActive && !others.length) {
      // On revient sur l'onglet utilisé juste avant ; à défaut, sur le voisin dans la liste du jour.
      next = recentTabOrder(this.state, space.id).find((x) => x !== id)
      if (!next) {
        const order = tabIdsIn(space.today)
        const i = order.indexOf(id)
        next = i >= 0 ? (order[i + 1] ?? order[i - 1]) : order[0]
      }
    }

    ;(this.app.ownerOf(id) ?? this).views.destroy(id)
    this.mediaTabs.delete(id)
    if (location.section === 'today') {
      const record = removeTab(this.state, id)
      if (record && !this.isPrivate) this.app.pushClosed({ record, location })
    } else if (tab.pinnedUrl) {
      tab.url = tab.pinnedUrl
    }
    if (wasActive) {
      space.activeTabId = undefined
      if (others.length) void this.selectTab(others[0])
      else if (next) void this.selectTab(next)
      else this.views.show([])
    }
    this.updateChrome()
    this.changed()
  }

  async reopenClosedTab(): Promise<void> {
    const closed = this.app.closed.shift()
    if (!closed) return
    const space = getSpace(this.state, closed.location.spaceId ?? '') ?? this.space
    const record = { ...closed.record, lastActiveAt: Date.now() }
    addTab(this.state, record, space.id)
    await this.selectTab(record.id)
  }

  private updateRecord(id: Id, patch: { url?: string; title?: string; favicon?: string }): void {
    const tab = this.state.tabs[id]
    if (!tab) return
    if (patch.url !== undefined && patch.url !== '') tab.url = patch.url
    if (patch.title) {
      tab.title = patch.title
      if (!this.isPrivate) this.app.history.updateTitle(tab.url, patch.title)
    }
    if (patch.favicon) tab.favicon = patch.favicon
    if (patch.url) this.syncBlocks()
    if (patch.url && id === this.activeTabId) this.updateChrome()
    this.changed()
  }

  /** Sélectionne le n-ième onglet visible (⌘1…⌘9 ; ⌘9 = dernier). */
  selectTabAt(n: number): void {
    const order = visibleTabOrder(this.state, this.spaceId)
    const id = n === 9 ? order.at(-1) : order[n - 1]
    if (id) void this.selectTab(id)
  }

  /** ⌥⌘↓ / ⌥⌘↑ : onglet voisin dans l'ordre de la sidebar. */
  selectAdjacentTab(delta: number): void {
    const order = visibleTabOrder(this.state, this.spaceId)
    if (!order.length) return
    const i = this.activeTabId ? order.indexOf(this.activeTabId) : -1
    void this.selectTab(order[(i + delta + order.length) % order.length])
  }

  /**
   * ⌃Tab / ⌃⇧Tab, comme ⌘Tab sous macOS : tant que ⌃ reste enfoncé, chaque appui déplace la
   * surbrillance dans le sélecteur (les 5 onglets les plus récemment utilisés, liste figée
   * au premier appui) ; l'onglet ne change qu'au relâchement de ⌃. Un appui bref n'affiche rien
   * et revient directement à l'onglet précédent.
   */
  selectRelativeTab(delta: number): void {
    if (!this.tabCycle) {
      const order = recentTabOrder(this.state, this.spaceId)
      if (order.length < 2) return
      const active = this.activeTabId ? splitMembers(this.state, this.activeTabId).tabs.find((id) => order.includes(id)) : undefined
      // L'onglet actif en tête, même si son horodatage a été dépassé (ex. clic dans un autre panneau du split).
      if (active) order.unshift(...order.splice(order.indexOf(active), 1))
      order.splice(TAB_SWITCHER_MAX)
      const timer = setTimeout(() => void this.showTabSwitcher(), TAB_SWITCHER_DELAY_MS)
      this.tabCycle = { order, index: active ? 0 : -1, timer, shown: false }
      // Image fraîche de la page quittée, pendant qu'elle est encore affichée.
      if (this.activeTabId) void this.captureThumbnail(this.activeTabId)
    }
    const cycle = this.tabCycle
    const from = cycle.index === -1 && delta > 0 ? -1 : Math.max(cycle.index, 0)
    cycle.index = (((from + delta) % cycle.order.length) + cycle.order.length) % cycle.order.length
    if (cycle.shown && this.overlay.current.kind === 'tab-switcher') this.overlay.update({ ...this.overlay.current, index: cycle.index })
  }

  private async showTabSwitcher(): Promise<void> {
    const cycle = this.tabCycle
    if (!cycle || cycle.shown) return
    cycle.shown = true
    const tabs = cycle.order.flatMap((id) => {
      const tab = this.state.tabs[id]
      return tab ? [{ id, title: tabTitle(tab), url: tab.url, favicon: tab.favicon, thumbnail: this.thumbnails.get(id) }] : []
    })
    cycle.order = tabs.map((t) => t.id)
    for (const id of this.thumbnails.keys()) if (!this.state.tabs[id]) this.thumbnails.delete(id)
    cycle.index = Math.min(cycle.index, tabs.length - 1)
    this.overlay.set({ kind: 'tab-switcher', tabs, index: cycle.index })
  }

  /**
   * Fin du parcours ⌃Tab : ⌃ relâché ou clic sur un onglet (`commit`), Échap ou fenêtre quittée (annulation).
   */
  endTabCycle(commit = true): void {
    const cycle = this.tabCycle
    if (!cycle) return
    this.tabCycle = null
    clearTimeout(cycle.timer)
    const target = commit ? cycle.order[cycle.index] : undefined
    if (target && this.state.tabs[target] && target !== this.activeTabId) void this.selectTab(target)
    if (this.overlay.current.kind === 'tab-switcher') {
      this.overlay.set({ kind: 'hidden' })
      this.focusPage()
    }
  }

  /** Miniature d'un onglet affiché, pour le sélecteur ⌃Tab (une vue masquée ne se capture pas). */
  private async captureThumbnail(id: Id): Promise<void> {
    const view = this.views.get(id)
    if (!view || view.webContents.isDestroyed() || !this.views.shown.includes(id)) return
    try {
      const image = await view.webContents.capturePage()
      if (image.isEmpty()) return
      const small = image.resize({ width: THUMBNAIL_WIDTH, quality: 'good' })
      this.thumbnails.set(id, `data:image/jpeg;base64,${small.toJPEG(72).toString('base64')}`)
    } catch {
      // Page en cours de destruction : on garde l'ancienne miniature.
    }
  }

  togglePinActive(): void {
    const id = this.activeTabId
    if (!id) return
    const section = locateTab(this.state, id)?.section
    moveTab(this.state, id, { section: section === 'today' ? 'pinned' : 'today', spaceId: this.spaceId }, 0)
    this.changed()
  }

  copyUrl(id: Id | null = this.activeTabId, markdown = false): void {
    const tab = id ? this.state.tabs[id] : undefined
    const url = (id && this.views.get(id)?.webContents.getURL()) || tab?.url
    if (!url || !tab) return
    clipboard.writeText(markdown ? `[${tabTitle(tab).replace(/[[\]]/g, '')}](${url})` : url)
    if (markdown) return this.showToast('Lien Markdown copié', url)
    if (this.copiedUrlShown === url) return void this.showQrToast(url)
    this.showToast('Lien copié', url)
    this.copiedUrlShown = url
  }

  /** Second ⌘⇧C sur le même lien : QR code à scanner avec un téléphone. */
  private async showQrToast(url: string): Promise<void> {
    this.copiedUrlShown = null
    const svg = await QRCode.toString(url, { type: 'svg', margin: 0, errorCorrectionLevel: 'M' }).catch(() => null)
    if (svg) this.showToast('Scanner le lien', url, svg)
  }

  /** Split View de l'onglet actif avec l'onglet suivant de la liste (⌃⇧=). */
  splitActiveWithNext(): void {
    const id = this.activeTabId
    if (!id) return
    const order = visibleTabOrder(this.state, this.spaceId).filter((x) => x !== id && locateTab(this.state, x)?.section !== 'favorites')
    const members = splitMembers(this.state, id).tabs
    const candidate = order.find((x) => !members.includes(x))
    if (!candidate) return
    createSplit(this.state, [...members, candidate])
    void this.selectTab(id)
  }

  // ── Peek ────────────────────────────────────────────────────────────────

  /** Arc : un lien d'un onglet épinglé ou favori vers un autre site s'ouvre dans Peek. */
  private shouldPeek(id: Id, url: string): boolean {
    const tab = this.state.tabs[id]
    const section = locateTab(this.state, id)?.section
    if (!tab?.pinnedUrl || section === 'today' || !/^https?:/.test(url) || isSignInUrl(url)) return false
    const from = hostOf(this.views.get(id)?.webContents.getURL() || tab.url)
    return !!from && hostOf(url) !== from && !hostOf(url).endsWith(`.${from}`) && !from.endsWith(`.${hostOf(url)}`)
  }

  async openPeek(url: string, fromId: Id): Promise<void> {
    this.closePeek(false)
    // Capturées avant que Peek ne les recouvre : l'overlay les affiche floutées derrière le panneau.
    const backdrop = this.capturePeekBackdrop()
    const profile = await this.profile(profileOfTab(this.state, fromId))
    const view = new WebContentsView({ webPreferences: { session: profile.session, sandbox: true, contextIsolation: true, nodeIntegration: false } })
    view.setBorderRadius(12)
    view.setBackgroundColor('#ffffff')
    this.peek = { view, profile, fromId, url }
    const update = () => {
      if (this.peek?.view !== view || view.webContents.isDestroyed()) return
      this.overlay.update({ kind: 'peek', url: view.webContents.getURL() || url, title: view.webContents.getTitle(), loading: view.webContents.isLoading(), backdrop: this.peek.backdrop })
    }
    view.webContents.on('page-title-updated', update)
    view.webContents.on('did-start-loading', update)
    view.webContents.on('did-stop-loading', update)
    view.webContents.on('did-navigate', () => {
      update()
      this.syncBlocks()
    })
    view.webContents.setWindowOpenHandler(({ url: target }) => {
      void this.newTab(target)
      return { action: 'deny' }
    })
    view.webContents.on('before-input-event', (_e, input) => {
      if (input.type === 'keyDown' && input.key === 'Escape') this.closePeek()
    })
    this.overlay.set({ kind: 'peek', url, title: '', loading: true })
    this.win.contentView.addChildView(view)
    this.layoutPeek()
    view.webContents.loadURL(url)
    this.syncBlocks()
    if (!this.peekBlock) view.webContents.focus()
    void backdrop.then((images) => {
      if (this.peek?.view !== view || !images.length) return
      this.peek.backdrop = images
      update()
    })
  }

  /** Pages affichées (une, ou plusieurs en Split View), en petites images : le flou n'a pas besoin de détail. */
  private async capturePeekBackdrop(): Promise<PeekBackdrop[]> {
    const shots = this.views.shown.map(async (id) => {
      const view = this.views.get(id)
      if (!view || view.webContents.isDestroyed()) return null
      try {
        const image = await view.webContents.capturePage()
        if (image.isEmpty()) return null
        const small = image.resize({ width: Math.max(1, Math.round(image.getSize().width / 4)), quality: 'good' })
        return { rect: view.getBounds(), src: `data:image/jpeg;base64,${small.toJPEG(70).toString('base64')}` }
      } catch {
        return null
      }
    })
    return (await Promise.all(shots)).filter((shot): shot is PeekBackdrop => !!shot)
  }

  private layoutPeek(): void {
    if (!this.peek) return
    this.peek.view.setBounds(peekBounds(this.views.currentLayout().card))
  }

  /** Ferme Peek (et l'overlay qui l'encadre). */
  private closePeek(hideOverlay = true): void {
    const peek = this.peek
    if (!peek) return
    this.peek = null
    this.peekBlock = null
    this.win.contentView.removeChildView(peek.view)
    if (!peek.view.webContents.isDestroyed()) peek.view.webContents.close()
    if (hideOverlay && this.overlay.current.kind === 'peek') this.overlay.set({ kind: 'hidden' })
  }

  /** Peek → onglet du jour (la page continue, sans rechargement). */
  private async expandPeek(): Promise<void> {
    const peek = this.peek
    if (!peek) return
    this.peek = null
    this.peekBlock = null
    this.win.contentView.removeChildView(peek.view)
    this.overlay.set({ kind: 'hidden' })
    await this.adoptPage(peek.view, peek.profile)
  }

  /**
   * Prend une page déjà chargée (Peek, mini-fenêtre, window.open) comme nouvel onglet du jour, dans le Space demandé
   * (sinon celui affiché), s'il utilise le profil de la page.
   */
  async adoptPage(view: WebContentsView, profile: ProfileContext, options: { spaceId?: Id; url?: string; background?: boolean } = {}): Promise<void> {
    const now = Date.now()
    const wc = view.webContents
    const record: TabRecord = { id: newId(), url: wc.getURL() || options.url || '', title: wc.getTitle(), createdAt: now, lastActiveAt: now }
    const space = spaceForProfile(this.state, profile.id, [options.spaceId, this.spaceId]) ?? this.space
    addTab(this.state, record, space.id)
    view.setBorderRadius(0)
    this.views.adoptView(record.id, view, profile)
    if (options.background) this.changed()
    else await this.selectTab(record.id)
  }

  // ── Import Arc ──────────────────────────────────────────────────────────

  /** Premier lancement : l'onboarding propose l'import depuis Arc. */
  offerArcImport(): void {
    if (!this.isPrivate) this.app.openOnboarding(this)
  }

  /** Importe depuis Arc les catégories choisies, puis installe les extensions retenues. */
  async runArcImport(options: ImportOptions): Promise<ImportResult> {
    if (this.isPrivate) return { ok: false, error: "L'import n'est pas possible depuis une fenêtre privée." }
    if (!hasArcData()) return { ok: false, error: "Aucune donnée d'Arc trouvée sur ce Mac." }
    try {
      const summary = importArc(this.state, readArcData(), options)
      const extensions = await installArcExtensions(summary.extensions, extensionsPathOf, async (id) => (await this.app.profile(id)).session)
      await this.selectSpace(this.state.activeSpaceId)
      this.app.rebuildMenu()
      this.changed()
      return { ok: true, counts: countsOf(summary, extensions) }
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : String(error) }
    }
  }

  // ── Spaces ──────────────────────────────────────────────────────────────

  private setSpace(id: Id): void {
    this.spaceId = id
    if (!this.isPrivate) this.state.activeSpaceId = id
  }

  async selectSpace(id: Id): Promise<void> {
    const space = getSpace(this.state, id)
    if (!space) return
    this.setSpace(id)
    await this.profile(space.profileId)
    if (space.activeTabId) await this.selectTab(space.activeTabId)
    else this.showTabs([])
    this.updateChrome()
    this.changed()
  }

  selectRelativeSpace(delta: number): void {
    const spaces = this.state.spaces
    const i = spaces.findIndex((s) => s.id === this.spaceId)
    void this.selectSpace(spaces[(i + delta + spaces.length) % spaces.length].id)
  }

  selectSpaceAt(n: number): void {
    const space = this.state.spaces[n - 1]
    if (space) void this.selectSpace(space.id)
  }

  // ── UI ──────────────────────────────────────────────────────────────────

  toggleSidebar(): void {
    this.sidebarVisible = !this.sidebarVisible
    if (this.sidebarVisible) this.floating.hide()
    this.updateChrome()
  }

  openCommandBar(mode: 'new-tab' | 'edit-url'): void {
    const tabId = this.activeTabId
    const initial = mode === 'edit-url' && tabId ? this.views.get(tabId)?.webContents.getURL() || this.state.tabs[tabId]?.url || '' : ''
    this.overlay.set({ kind: 'command-bar', mode: tabId ? mode : 'new-tab', initial, tabId })
  }

  openFind(): void {
    const tabId = this.activeTabId
    if (tabId) this.overlay.set({ kind: 'find', tabId, matches: 0, activeMatch: 0 })
  }

  openLibrary(tab: 'downloads' | 'archive' | 'history'): void {
    if (!this.sidebarVisible) this.toggleSidebar()
    this.sendEvent({ type: 'open-library', tab })
  }

  openThemeEditor(spaceId: Id = this.spaceId, anchor?: Rect): void {
    const { sidebarWidth, sidebarPosition } = this.state.settings
    const [width] = this.win.getContentSize()
    const fallback = { x: sidebarPosition === 'left' ? sidebarWidth - 40 : width - sidebarWidth, y: 160, width: 0, height: 0 }
    this.overlay.set({ kind: 'theme-editor', spaceId }, anchor ?? fallback)
  }

  private closeOverlay(): void {
    const current = this.overlay.current
    if (current.kind === 'dialog') return answerDialog(current.dialog.id)
    // Échap sur une demande d'autorisation : refusée cette fois, sans la mémoriser (comme Chrome).
    if (current.kind === 'permission') return this.answerPermission(current.requestId, { decision: 'deny', rememberIt: false })
    if (current.kind === 'tab-switcher') return this.endTabCycle(false)
    if (current.kind === 'find') this.views.get(current.tabId)?.webContents.stopFindInPage('clearSelection')
    if (current.kind === 'peek') this.closePeek()
    else this.overlay.set({ kind: 'hidden' })
    this.focusPage()
  }

  /** ⌘W : ferme ce qui recouvre la page (Command bar, Peek, menu…) plutôt que l'onglet. Faux s'il n'y avait rien à fermer. */
  dismissOverlay(): boolean {
    if (!closesBeforeTab(this.overlay.current.kind)) return false
    this.closeOverlay()
    return true
  }

  toggleDevMode(host = hostOf(this.state.tabs[this.activeTabId ?? '']?.url ?? '')): void {
    if (!host) return
    const hosts = this.state.settings.devModeHosts
    const enabled = hosts.includes(host)
    this.state.settings.devModeHosts = enabled ? hosts.filter((h) => h !== host) : [...hosts, host]
    this.showToast(enabled ? 'Developer Mode désactivé' : 'Developer Mode activé', host)
    this.updateChrome()
    this.changed()
    if (this.overlay.current.kind === 'site-controls') void this.openSiteControls()
  }

  // ── Contrôles du site et extensions ─────────────────────────────────────

  private async siteInfo(tabId: Id): Promise<SiteInfo | undefined> {
    const tab = this.state.tabs[tabId]
    if (!tab) return undefined
    const wc = this.views.get(tabId)?.webContents
    const url = wc?.getURL() || tab.url
    let origin = ''
    let secure = false
    try {
      const parsed = new URL(url)
      origin = parsed.origin
      secure = parsed.protocol === 'https:'
    } catch {
      /* URL interne */
    }
    return {
      tabId,
      url,
      host: hostOf(url),
      origin,
      secure,
      zoom: wc?.getZoomFactor() ?? 1,
      devMode: isDevModeUrl(url, this.state.settings.devModeHosts),
      permissions: /^https?:/.test(origin) ? sitePermissions(permissionDecisions(), origin) : [],
      screenTime: this.isPrivate ? null : this.app.screenTime.usageFor(url),
    }
  }

  /** Menu « Contrôles du site » : réglages du site et extensions du profil. */
  async openSiteControls(anchor?: Rect): Promise<void> {
    if (anchor) this.siteControlsAnchor = anchor
    const tabId = this.activeTabId
    const site = tabId ? await this.siteInfo(tabId) : undefined
    if (!site) return
    const extensions = await this.extensionList()
    const partition = partitionOf(this.space.profileId)
    const theme = this.space.theme
    this.overlay.set({ kind: 'site-controls', site, extensions, partition, anchor: this.siteControlsAnchor, theme }, this.siteControlsAnchor)
  }

  /** Extensions du profil affiché ayant un bouton : épinglées (import Arc) d'abord, puis par nom. */
  private async extensionList(): Promise<ExtensionInfo[]> {
    if (this.isPrivate) return []
    const profile = await this.profile(this.space.profileId)
    const pinned = this.state.settings.pinnedExtensions[this.space.profileId] ?? []
    const rank = (id: string) => (pinned.includes(id) ? pinned.indexOf(id) : pinned.length)
    return profile.session.extensions
      .getAllExtensions()
      .filter((e) => e.manifest.action || e.manifest.browser_action)
      .sort((a, b) => rank(a.id) - rank(b.id) || a.name.localeCompare(b.name))
      .map((e) => ({ id: e.id, name: e.name }))
  }

  /** Position d'un élément de la sidebar flottante, ramenée aux coordonnées de la fenêtre. */
  private translateAnchor(sender: WebContents | undefined, anchor: Rect): Rect {
    if (sender !== this.floating.view.webContents) return anchor
    const bounds = this.floating.view.getBounds()
    return { ...anchor, x: anchor.x + bounds.x, y: anchor.y + bounds.y }
  }

  /** Library > Historique : recherche, ou dernières pages visitées si la requête est vide. */
  searchHistory(query: string) {
    if (this.isPrivate) return []
    const entries = query.trim() ? this.app.history.search(query, 60) : this.app.history.recent(60)
    return entries.map(({ url, title, lastVisitAt }) => ({ url, title, lastVisitAt }))
  }

  // ── Command bar ─────────────────────────────────────────────────────────

  async suggest(query: string): Promise<Suggestion[]> {
    const q = query.trim()
    if (!q) return this.recentTabs()
    const lower = q.toLowerCase()
    const results: Suggestion[] = []
    const looksLikeUrl = !/\s/.test(q) && (/^[a-z]+:\/\//i.test(q) || /^[^/\s]+\.[a-z]{2,}/i.test(q) || /^localhost/i.test(q))

    // Complétion inline : le site le plus fréquenté dont l'adresse commence par le texte tapé passe en tête.
    const candidates = this.isPrivate ? [] : this.app.history.completions(q, 8)
    const completion = pickCompletion(q, candidates)
    if (completion) {
      results.push({ kind: 'url', title: normalizeForMatch(completion.url), subtitle: 'Site visité', url: completion.url, autocomplete: completion.text })
    }
    const engine = SEARCH_ENGINES[this.state.settings.searchEngine]
    if (looksLikeUrl) results.push({ kind: 'url', title: q, url: this.resolve(q) })
    else results.push({ kind: 'search', title: q, subtitle: `Rechercher sur ${engine.name}`, url: this.resolve(q) })

    const openTabs = Object.values(this.state.tabs)
      .filter((t) => tabTitle(t).toLowerCase().includes(lower) || t.url.toLowerCase().includes(lower))
      .sort((a, b) => b.lastActiveAt - a.lastActiveAt)
      .slice(0, 4)
    for (const t of openTabs) results.push({ kind: 'tab', title: tabTitle(t), subtitle: 'Passer à cet onglet', url: t.url, tabId: t.id, favicon: t.favicon })

    // Autres sites fréquentés qui commencent par le texte tapé.
    const seen = new Set([...openTabs.map((t) => t.url), ...(completion ? [completion.url] : [])])
    for (const c of candidates.filter((c) => c.isHost && !seen.has(c.url)).slice(0, 2)) {
      seen.add(c.url)
      results.push({ kind: 'history', title: normalizeForMatch(c.url), subtitle: c.url, url: c.url })
    }

    // Commandes (« nouveau space », « réglages », « historique »…) et Spaces.
    const words = lower.split(/\s+/)
    const matches = (label: string) => {
      const l = label.toLowerCase().normalize('NFD').replace(/\p{Diacritic}/gu, '')
      return words.every((w) => l.includes(w.normalize('NFD').replace(/\p{Diacritic}/gu, '')))
    }
    const commands: Suggestion[] = [
      ...this.state.spaces.filter((s) => s.id !== this.spaceId && matches(`space ${s.name}`)).map((s) => ({ kind: 'command' as const, title: `Aller au Space « ${s.name} »`, command: `goto-space:${s.id}` })),
      ...COMMANDS.filter((c) => c.palette !== false && matches(c.label)).map((c) => ({ kind: 'command' as const, title: c.label, subtitle: 'Commande', command: c.id })),
    ]
    if (matches('réglages preferences settings')) commands.push({ kind: 'command', title: 'Réglages de Browsy', subtitle: 'Commande', command: 'settings.open' })
    results.push(...commands.slice(0, 3))

    if (!this.isPrivate) {
      for (const entry of this.app.history.search(q, 5)) {
        if (seen.has(entry.url)) continue
        seen.add(entry.url)
        results.push({ kind: 'history', title: entry.title || entry.url, subtitle: entry.url, url: entry.url })
      }
    }

    for (const s of await this.searchSuggestions(q)) {
      if (s.toLowerCase() !== lower) results.push({ kind: 'search', title: s, url: engine.url(s) })
    }
    return results.slice(0, 10)
  }

  private recentTabs(): Suggestion[] {
    return Object.values(this.state.tabs)
      .filter((t) => t.id !== this.activeTabId)
      .sort((a, b) => b.lastActiveAt - a.lastActiveAt)
      .slice(0, 6)
      .map((t) => ({ kind: 'tab', title: tabTitle(t), subtitle: 'Passer à cet onglet', url: t.url, tabId: t.id, favicon: t.favicon }))
  }

  private async searchSuggestions(q: string): Promise<string[]> {
    if (this.isPrivate) return []
    try {
      const response = await net.fetch(`https://suggestqueries.google.com/complete/search?client=firefox&q=${encodeURIComponent(q)}`, {
        signal: AbortSignal.timeout(800),
      })
      const [, suggestions] = (await response.json()) as [string, string[]]
      return suggestions.slice(0, 4)
    } catch {
      return []
    }
  }

  private async runCommand(id: string): Promise<void> {
    if (id.startsWith('goto-space:')) return this.selectSpace(id.slice('goto-space:'.length))
    if (id === 'settings.open') return this.app.openSettings()
    await COMMANDS.find((c) => c.id === id)?.run(this)
  }

  // ── Actions de l'UI ─────────────────────────────────────────────────────

  async dispatch(action: BrowserAction | OverlayAction | LittleAction, sender?: WebContents): Promise<void> {
    const s = this.state
    switch (action.type) {
      case 'tab.new':
        await this.newTab(action.url)
        break
      case 'tab.select':
        await this.selectTab(action.id)
        break
      case 'tab.close':
        this.closeTab(action.id)
        break
      case 'tab.navigate': {
        const wc = this.views.get(action.id)?.webContents
        wc?.loadURL(this.resolve(action.input))
        // Rend le clavier à la page, comme après une saisie dans la barre de commande.
        wc?.focus()
        break
      }
      case 'tab.back':
        this.views.get(action.id)?.webContents.navigationHistory.goBack()
        break
      case 'tab.forward':
        this.views.get(action.id)?.webContents.navigationHistory.goForward()
        break
      case 'tab.reload':
        this.views.get(action.id)?.webContents.reload()
        break
      case 'tab.resetToPinned': {
        const tab = s.tabs[action.id]
        if (tab?.pinnedUrl) this.views.get(action.id)?.webContents.loadURL(tab.pinnedUrl)
        break
      }
      case 'tab.toggleMute': {
        const wc = this.views.get(action.id)?.webContents
        wc?.setAudioMuted(!wc.isAudioMuted())
        this.broadcast()
        break
      }
      case 'tab.move':
        moveTab(s, action.id, action.to, action.index)
        this.changed()
        break
      case 'tab.rename': {
        const tab = s.tabs[action.id]
        if (tab) tab.customTitle = action.title.trim() && action.title.trim() !== tab.title ? action.title.trim() : undefined
        this.changed()
        break
      }
      case 'tab.contextMenu':
        this.tabContextMenu(action.id)
        break
      case 'tab.copyUrl':
        this.copyUrl(action.id ?? this.activeTabId, action.markdown)
        break
      case 'toast.dismiss':
        this.hideToast()
        break
      case 'tab.devtools':
        this.views.get(action.id)?.webContents.openDevTools()
        break
      case 'split.create':
        if (createSplit(s, action.ids)) await this.selectTab(action.ids[0])
        break
      case 'split.dissolve': {
        const active = this.activeTabId
        dissolveSplit(s, action.id)
        if (active) await this.selectTab(active)
        break
      }
      case 'folder.new': {
        const folder = createFolder(s, action.spaceId)
        this.changed()
        if (folder) this.sendEvent({ type: 'rename-folder', spaceId: action.spaceId, id: folder.id })
        break
      }
      case 'folder.toggle': {
        const folder = findFolder(getSpace(s, action.spaceId)?.pinned ?? [], action.id)
        if (folder) folder.open = !folder.open
        this.changed()
        break
      }
      case 'folder.rename': {
        const folder = findFolder(getSpace(s, action.spaceId)?.pinned ?? [], action.id)
        if (folder && action.title.trim()) folder.title = action.title.trim()
        this.changed()
        break
      }
      case 'folder.move':
        if (moveFolder(s, action.spaceId, action.id, action.parentId, action.index)) this.changed()
        break
      case 'folder.contextMenu':
        this.folderContextMenu(action.spaceId, action.id)
        break
      case 'space.select':
        await this.selectSpace(action.id)
        break
      case 'space.new': {
        if (this.isPrivate) break
        const space = createSpace(s, `Space ${s.spaces.length + 1}`, this.space.profileId)
        await this.selectSpace(space.id)
        this.sendEvent({ type: 'rename-space', id: space.id })
        break
      }
      case 'space.update': {
        const space = getSpace(s, action.id)
        if (!space) break
        if (action.name?.trim()) space.name = action.name.trim()
        if (action.icon !== undefined) space.icon = action.icon
        if (action.theme) space.theme = action.theme
        if (action.archiveAfterHours !== undefined) space.archiveAfterHours = action.archiveAfterHours ?? undefined
        this.changed()
        break
      }
      case 'space.contextMenu':
        this.spaceContextMenu(action.id)
        break
      case 'space.newMenu':
        Menu.buildFromTemplate([
          { label: 'Nouvel onglet', accelerator: 'CmdOrCtrl+T', click: () => this.openCommandBar('new-tab') },
          { label: 'Nouveau dossier', click: () => void this.dispatch({ type: 'folder.new', spaceId: this.spaceId }) },
          { type: 'separator' },
          { label: 'Nouveau Space', enabled: !this.isPrivate, click: () => void this.dispatch({ type: 'space.new' }) },
        ]).popup({ window: this.win })
        break
      case 'today.clear': {
        const space = getSpace(s, action.spaceId)
        if (!space) break
        for (const id of tabIdsIn(space.today)) {
          ;(this.app.ownerOf(id) ?? this).views.destroy(id)
          archiveTab(s, id)
        }
        if (space.id === this.spaceId && !space.activeTabId) this.showTabs([])
        this.updateChrome()
        this.changed()
        break
      }
      case 'download.open':
        this.app.downloads.open(action.id)
        break
      case 'download.reveal':
        this.app.downloads.reveal(action.id)
        break
      case 'download.clear':
        this.app.downloads.clearFinished()
        break
      case 'devMode.toggle':
        this.toggleDevMode(action.host)
        break
      case 'settings.update':
        Object.assign(this.app.state.settings, action.patch)
        if (this.isPrivate) Object.assign(s.settings, action.patch)
        if (action.patch.shortcuts) this.app.rebuildMenu()
        for (const browser of this.app.windows) browser.updateChrome()
        this.app.changed()
        break
      case 'ui.sidebarWidth':
        s.settings.sidebarWidth = Math.round(action.width)
        if (s !== this.app.state) this.app.state.settings.sidebarWidth = s.settings.sidebarWidth
        for (const browser of this.app.windows) browser.updateChrome()
        if (action.commit) this.app.changed()
        break
      case 'ui.toggleSidebar':
        this.toggleSidebar()
        break
      case 'ui.commandBar':
        this.openCommandBar(action.mode)
        break
      case 'ui.siteControls':
        // Bouton bascule : un second clic referme le menu.
        if (this.overlay.toggledOff((o) => o.kind === 'site-controls')) this.closeOverlay()
        else await this.openSiteControls(this.translateAnchor(sender, action.anchor))
        break
      case 'ui.siteControlsAnchor':
        // Seule la sidebar fixe compte : la flottante est masquée la plupart du temps.
        if (sender === this.win.webContents) this.siteControlsAnchor = action.anchor
        break
      case 'ui.themeEditor':
        if (this.overlay.toggledOff((o) => o.kind === 'theme-editor' && o.spaceId === action.spaceId)) this.closeOverlay()
        else this.openThemeEditor(action.spaceId, action.anchor ? this.translateAnchor(sender, action.anchor) : undefined)
        break
      case 'ui.openSettings':
        this.app.openSettings()
        break
      case 'archive.restore': {
        const [entry] = s.archive.splice(action.index, 1)
        if (!entry) break
        const space = getSpace(s, entry.spaceId) ?? this.space
        if (space.id !== this.spaceId) await this.selectSpace(space.id)
        await this.newTab(entry.url)
        break
      }
      case 'history.open':
        await this.newTab(action.url)
        break
      case 'media.toggle': {
        const wc = (this.app.ownerOf(action.id) ?? this).views.get(action.id)?.webContents
        if (wc) await wc.executeJavaScript(TOGGLE_MEDIA, true).catch(() => {})
        this.broadcast()
        break
      }
      case 'profile.create': {
        const profile = { id: newId(), name: action.name.trim() || 'Nouveau profil' }
        this.app.state.profiles.push(profile)
        this.app.state.favorites[profile.id] = []
        this.app.changed()
        break
      }
      case 'profile.rename': {
        const profile = this.app.state.profiles.find((p) => p.id === action.id)
        if (profile && action.name.trim()) profile.name = action.name.trim()
        this.app.changed()
        break
      }
      case 'profile.delete': {
        const state = this.app.state
        if (action.id === DEFAULT_PROFILE_ID || state.spaces.some((sp) => sp.profileId === action.id)) break
        const profile = state.profiles.find((p) => p.id === action.id)
        const response = await this.app.showDialog({
          icon: 'warning',
          title: `Supprimer le profil « ${profile?.name ?? ''} » ?`,
          detail: 'Ses cookies, connexions, extensions et favoris seront effacés.',
          buttons: [{ label: 'Annuler' }, { label: 'Supprimer', kind: 'danger' }],
          cancelIndex: 0,
        })
        if (response !== 1) break
        for (const id of state.favorites[action.id] ?? []) removeTab(state, id)
        delete state.favorites[action.id]
        state.profiles = state.profiles.filter((p) => p.id !== action.id)
        delete state.settings.pinnedExtensions[action.id]
        await (await this.app.profile(action.id)).session.clearStorageData()
        this.app.changed()
        break
      }
      case 'arc.import':
        this.app.openSettings('import')
        break
      case 'command.run':
        await this.runCommand(action.id)
        break
      case 'update.check':
        await this.app.updater.check()
        break
      case 'update.install':
        await this.app.updater.install()
        break
      case 'update.dismiss':
        this.app.updater.dismiss()
        break
      case 'update.notes':
        this.app.openSettings('about')
        break
      case 'update.fit':
        this.updateHeight = Math.ceil(action.height)
        if (this.updateBubble.visible) this.updateBubble.show()
        break
      case 'browser.setDefault':
        electronApp.setAsDefaultProtocolClient('http')
        electronApp.setAsDefaultProtocolClient('https')
        this.app.rebuildMenu()
        break
      case 'overlay.close':
        this.closeOverlay()
        break
      case 'tabSwitcher.select':
        if (this.tabCycle) {
          const index = this.tabCycle.order.indexOf(action.tabId)
          if (index !== -1) this.tabCycle.index = index
          this.endTabCycle()
        }
        break
      case 'overlay.fit':
        this.overlay.fit(action.height)
        break
      case 'commandBar.submit': {
        const current = this.overlay.current
        this.closeOverlay()
        const { suggestion, input } = action
        if (suggestion?.kind === 'tab' && suggestion.tabId) {
          await this.selectTab(suggestion.tabId)
          break
        }
        if (suggestion?.kind === 'command' && suggestion.command) {
          await this.runCommand(suggestion.command)
          break
        }
        const url = suggestion?.url ?? this.resolve(input)
        if (current.kind === 'command-bar' && current.mode === 'edit-url' && current.tabId) this.views.get(current.tabId)?.webContents.loadURL(url)
        else await this.newTab(url)
        break
      }
      case 'find.query': {
        const current = this.overlay.current
        if (current.kind !== 'find') break
        const wc = this.views.get(current.tabId)?.webContents
        if (!action.text) {
          wc?.stopFindInPage('clearSelection')
          this.overlay.set({ ...current, matches: 0, activeMatch: 0 })
        } else {
          wc?.findInPage(action.text, { forward: action.forward, findNext: action.findNext })
        }
        break
      }
      case 'site.zoom': {
        const wc = this.views.get(action.tabId)?.webContents
        if (!wc) break
        const levels = [0.5, 0.67, 0.75, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3]
        const index = levels.findIndex((l) => l >= wc.getZoomFactor() - 0.001)
        wc.setZoomFactor(action.delta === 0 ? 1 : levels[Math.min(levels.length - 1, Math.max(0, index + action.delta))])
        if (this.overlay.current.kind === 'site-controls') void this.openSiteControls()
        break
      }
      case 'dialog.answer':
        answerDialog(action.id, action.index)
        break
      case 'permission.answer':
        this.answerPermission(action.requestId, { decision: action.decision, rememberIt: action.remember })
        break
      case 'site.permission':
        setPermission(action.key, action.decision)
        if (this.overlay.current.kind === 'site-controls') void this.openSiteControls()
        break
      case 'site.forgetPermissions':
        forgetSite(action.origin)
        if (this.overlay.current.kind === 'site-controls') void this.openSiteControls()
        break
      case 'site.permissionMenu': {
        const site = await this.siteInfo(action.tabId)
        const permission = site?.permissions.find((p) => p.key === action.key)
        if (site && permission) this.permissionMenu(site.host, permission)
        break
      }
      case 'site.moreMenu': {
        const site = await this.siteInfo(action.tabId)
        Menu.buildFromTemplate([
          {
            label: 'Effacer les cookies et données du site',
            enabled: !!site?.origin,
            click: () => void this.dispatch({ type: 'site.clearData', tabId: action.tabId }),
          },
          { type: 'separator' },
          { label: 'Autorisations des sites…', click: () => this.app.openSettings('sites') },
          { label: 'Réglages de Browsy…', click: () => void this.dispatch({ type: 'ui.openSettings' }) },
        ]).popup({ window: this.win })
        break
      }
      case 'site.clearData': {
        const site = await this.siteInfo(action.tabId)
        const wc = this.views.get(action.tabId)?.webContents
        if (!site?.origin || !wc) break
        await wc.session.clearStorageData({ origin: site.origin })
        this.closeOverlay()
        this.showToast('Données du site effacées', site.host)
        wc.reload()
        break
      }
      case 'screenTime.limitMenu': {
        const site = await this.siteInfo(action.tabId)
        if (site) this.limitMenu(site.url)
        break
      }
      case 'screenTime.setLimit':
        this.app.screenTime.setLimit(action.host, action.minutes)
        this.app.checkScreenTime()
        if (this.overlay.current.kind === 'site-controls') void this.openSiteControls()
        break
      case 'screenTime.extend':
        this.app.screenTime.extend(action.host)
        this.app.checkScreenTime()
        break
      case 'screenTime.setRetention': {
        const { screenTime } = this.app
        if (screenTime.wouldPurge(action.days)) {
          const response = await this.app.showDialog({
            icon: 'warning',
            title: 'Raccourcir la durée de conservation ?',
            detail: 'Les relevés de temps d’écran plus anciens seront effacés.',
            buttons: [{ label: 'Annuler' }, { label: 'Effacer', kind: 'danger' }],
            cancelIndex: 0,
          })
          if (response !== 1) break
        }
        screenTime.setRetention(action.days)
        break
      }
      case 'screenTime.clear': {
        const response = await this.app.showDialog({
          icon: 'warning',
          title: 'Effacer tout le temps d’écran ?',
          detail: 'Les relevés de tous les sites seront effacés, aujourd’hui compris. Les limites restent en place.',
          buttons: [{ label: 'Annuler' }, { label: 'Effacer', kind: 'danger' }],
          cancelIndex: 0,
        })
        if (response !== 1) break
        this.app.screenTime.clear()
        this.app.checkScreenTime()
        break
      }
      case 'peek.expand':
        await this.expandPeek()
        break
      case 'peek.close':
        this.closePeek()
        break
      case 'little.expand':
      case 'little.back':
      case 'little.forward':
      case 'little.reload':
      case 'little.copy':
      case 'little.extend':
      case 'little.spaces':
        break
    }
  }

  // ── Menus contextuels natifs ────────────────────────────────────────────

  private tabContextMenu(id: Id): void {
    const s = this.state
    const tab = s.tabs[id]
    const location = locateTab(s, id)
    if (!tab || !location) return
    const spaceId = location.spaceId ?? this.spaceId
    const move = (to: TabLocation) => () => {
      moveTab(s, id, to, to.section === 'today' ? 0 : -1)
      this.changed()
    }
    const otherSpaces = s.spaces.filter((sp) => sp.id !== location.spaceId)
    const active = this.activeTabId
    const template: Electron.MenuItemConstructorOptions[] = [
      location.section === 'favorites'
        ? { label: 'Retirer des favoris', click: move({ section: 'pinned', spaceId }) }
        : { label: 'Ajouter aux favoris', click: move({ section: 'favorites', spaceId }) },
      location.section === 'pinned'
        ? { label: 'Désépingler', click: move({ section: 'today', spaceId }) }
        : location.section === 'today'
          ? { label: 'Épingler', click: move({ section: 'pinned', spaceId }) }
          : { label: 'Épingler dans ce Space', click: move({ section: 'pinned', spaceId: this.spaceId }) },
      ...(location.section !== 'today' ? [{ label: 'Renommer…', click: () => this.sendEvent({ type: 'rename-tab', id }) }] : []),
      ...(tab.pinnedUrl && tab.pinnedUrl !== tab.url ? [{ label: "Revenir à l'URL d'origine", click: () => void this.dispatch({ type: 'tab.resetToPinned', id }) }] : []),
      // Une page de connexion est à usage unique : elle ne peut pas servir d'adresse d'origine.
      ...(tab.pinnedUrl && tab.pinnedUrl !== tab.url && !isSignInUrl(tab.url)
        ? [
            {
              label: "Remplacer l'URL par la page actuelle",
              click: () => {
                tab.pinnedUrl = tab.url
                this.changed()
                this.showToast('URL remplacée', tab.url)
              },
            },
          ]
        : []),
      { type: 'separator' },
      ...(location.splitId
        ? [{ label: 'Quitter le Split View', click: () => void this.dispatch({ type: 'split.dissolve', id: location.splitId! }) }]
        : active && active !== id && location.section !== 'favorites' && locateTab(s, active)?.section !== 'favorites'
          ? [{ label: "Split View avec l'onglet actif", click: () => void this.dispatch({ type: 'split.create', ids: [active, id] }) }]
          : []),
      { label: 'Copier le lien', click: () => this.copyUrl(id) },
      { label: 'Dupliquer', click: () => void this.newTab(tab.url, { background: true, profileId: location.profileId }) },
      ...(!this.isPrivate ? [{ label: 'Ouvrir dans une nouvelle fenêtre', click: () => void this.openInNewWindow(id) }] : []),
      ...(otherSpaces.length && location.section !== 'favorites'
        ? [
            {
              label: 'Déplacer vers',
              submenu: otherSpaces.map((sp) => ({ label: sp.name, click: move({ section: location.section === 'pinned' ? 'pinned' : 'today', spaceId: sp.id }) })),
            },
          ]
        : []),
      { type: 'separator' },
      {
        label: location.section === 'today' ? "Fermer l'onglet" : this.views.has(id) ? 'Décharger' : 'Supprimer',
        click: () => {
          if (location.section !== 'today' && !this.views.has(id)) {
            removeTab(s, id)
            this.changed()
          } else this.closeTab(id)
        },
      },
    ]
    Menu.buildFromTemplate(template).popup({ window: this.win })
  }

  /** Ouvre l'onglet dans une nouvelle fenêtre, sur son Space. */
  private async openInNewWindow(id: Id): Promise<void> {
    const spaceId = locateTab(this.state, id)?.spaceId ?? this.spaceId
    const browser = this.app.newWindow({ spaceId })
    await browser.selectTab(id)
  }

  private folderContextMenu(spaceId: Id, folderId: Id): void {
    Menu.buildFromTemplate([
      { label: 'Renommer', click: () => this.sendEvent({ type: 'rename-folder', spaceId, id: folderId }) },
      {
        label: 'Supprimer le dossier',
        click: () => {
          deleteFolder(this.state, spaceId, folderId)
          this.changed()
        },
      },
    ]).popup({ window: this.win })
  }

  private spaceContextMenu(spaceId: Id): void {
    const s = this.state
    const space = getSpace(s, spaceId)
    if (!space) return
    const archiveOptions: [string, number | null][] = [
      ['Réglage général', null],
      ['12 heures', 12],
      ['24 heures', 24],
      ['7 jours', 24 * 7],
      ['30 jours', 24 * 30],
      ['Jamais', 0],
    ]
    const template: Electron.MenuItemConstructorOptions[] = [
      { label: 'Renommer…', click: () => this.sendEvent({ type: 'rename-space', id: spaceId }) },
      { label: 'Thème et icône…', click: () => this.openThemeEditor(spaceId) },
      {
        label: 'Couleur rapide',
        submenu: SPACE_PALETTE.map((color, i) => ({
          label: COLOR_NAMES[i] ?? color,
          type: 'radio' as const,
          checked: space.theme.colors.length === 1 && space.theme.colors[0] === color,
          click: () => void this.dispatch({ type: 'space.update', id: spaceId, theme: { ...space.theme, colors: [color] } }),
        })),
      },
      {
        label: 'Archiver les onglets après',
        submenu: archiveOptions.map(([label, hours]) => ({
          label,
          type: 'radio' as const,
          checked: (space.archiveAfterHours ?? null) === hours,
          click: () => void this.dispatch({ type: 'space.update', id: spaceId, archiveAfterHours: hours }),
        })),
      },
      ...(!this.isPrivate
        ? [
            {
              label: 'Profil',
              submenu: [
                ...s.profiles.map((p) => ({
                  label: p.name,
                  type: 'radio' as const,
                  checked: space.profileId === p.id,
                  click: () => this.setSpaceProfile(spaceId, p.id),
                })),
                { type: 'separator' as const },
                {
                  label: `Nouveau profil « ${space.name} »`,
                  click: () => {
                    const profile = { id: newId(), name: space.name }
                    s.profiles.push(profile)
                    s.favorites[profile.id] = []
                    this.setSpaceProfile(spaceId, profile.id)
                  },
                },
              ],
            },
          ]
        : []),
      { type: 'separator' },
      { label: 'Nouveau dossier', click: () => void this.dispatch({ type: 'folder.new', spaceId }) },
      { label: 'Nouveau Space', enabled: !this.isPrivate, click: () => void this.dispatch({ type: 'space.new' }) },
      { type: 'separator' },
      {
        label: 'Supprimer le Space…',
        enabled: s.spaces.length > 1,
        click: async () => {
          const response = await this.showDialog({
            icon: 'warning',
            title: `Supprimer le Space « ${space.name} » ?`,
            detail: 'Ses onglets épinglés et ses onglets du jour seront supprimés.',
            buttons: [{ label: 'Annuler' }, { label: 'Supprimer', kind: 'danger' }],
            cancelIndex: 0,
          })
          if (response !== 1) return
          for (const id of deleteSpace(s, spaceId)) (this.app.ownerOf(id) ?? this).views.destroy(id)
          for (const browser of this.app.windows) if (!getSpace(s, browser.spaceId)) await browser.selectSpace(s.spaces[0].id)
          this.changed()
        },
      },
    ]
    Menu.buildFromTemplate(template).popup({ window: this.win })
  }

  /**
   * Changer le profil d'un Space : ses onglets basculent dans l'autre session (cookies, logins).
   * On décharge leurs vues ; elles se rechargeront dans la bonne session.
   */
  private setSpaceProfile(spaceId: Id, profileId: Id): void {
    const space = getSpace(this.state, spaceId)
    if (!space || space.profileId === profileId) return
    for (const browser of this.app.windows) {
      for (const id of tabIdsIn([...space.pinned, ...space.today])) browser.views.destroy(id)
    }
    space.profileId = profileId
    if (spaceId === this.spaceId) void this.selectSpace(spaceId)
    this.changed()
  }
}
