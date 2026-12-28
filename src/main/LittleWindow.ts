import { join } from 'node:path'
import { BrowserWindow, Menu, WebContentsView, clipboard, type WebContents } from 'electron'
import type { LittleAction, LittleState } from '../shared/ipc'
import { getSpace, type Id } from '../shared/model'
import type { App } from './App'
import { loadUi } from './floating'
import { holdPage } from './pageHold'
import type { ProfileContext } from './profiles'
import type { TrackedPage } from './screenTimeTracker'

/** À garder en phase avec `.little-bar` et `.little-page` (styles.css). */
const BAR_HEIGHT = 48
const INSET = 8

/**
 * Mini-fenêtre (Little Arc) : pour les liens venus d'autres applications.
 * ⌘O (ou le bouton) la bascule en onglet, sans recharger la page, dans le Space affiché ou celui qu'on choisit.
 */
export class LittleWindow {
  readonly win: BrowserWindow
  private view: WebContentsView | null = null
  private profile: ProfileContext | null = null
  private expanding = false

  constructor(
    private readonly app: App,
    private readonly url: string,
    profileId: Id,
  ) {
    this.win = new BrowserWindow({
      width: 980,
      height: 700,
      minWidth: 420,
      minHeight: 300,
      titleBarStyle: 'hidden',
      trafficLightPosition: { x: 18, y: 17 },
      vibrancy: 'under-window',
      visualEffectState: 'active',
      backgroundColor: '#00000000',
      show: false,
      webPreferences: { preload: join(__dirname, '../preload/ui.js'), sandbox: true, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false },
    })
    loadUi(this.win.webContents, 'little')
    this.win.webContents.on('did-finish-load', () => this.broadcast())
    this.win.once('ready-to-show', () => {
      this.win.show()
      // Le clavier à la page, pas au premier bouton de la barre.
      this.view?.webContents.focus()
    })
    this.win.on('resize', () => this.layout())
    this.win.webContents.on('before-input-event', (event, input) => this.shortcut(event, input))
    this.win.on('closed', () => {
      const wc = this.view?.webContents
      if (wc && !wc.isDestroyed()) {
        this.profile?.extensions?.removeTab(wc)
        wc.close()
      }
      this.view = null
    })
    void this.load(url, profileId)
  }

  private async load(url: string, profileId: Id): Promise<void> {
    const profile = await this.app.profile(profileId)
    if (this.win.isDestroyed()) return
    this.profile = profile
    const view = new WebContentsView({ webPreferences: { session: profile.session, sandbox: true, contextIsolation: true, nodeIntegration: false } })
    view.setBorderRadius(10)
    view.setBackgroundColor('#ffffff')
    this.view = view
    this.win.contentView.addChildView(view)
    profile.extensions?.addTab(view.webContents, this.win)
    const wc = view.webContents
    for (const event of ['did-start-loading', 'did-stop-loading', 'page-title-updated', 'page-favicon-updated', 'did-navigate', 'did-navigate-in-page'] as const) {
      wc.on(event as 'did-stop-loading', () => this.broadcast())
    }
    wc.on('page-favicon-updated', (_e, favicons) => {
      this.favicon = favicons[0]
      this.broadcast()
    })
    wc.on('before-input-event', (event, input) => {
      // Une fois la page passée en onglet, ses raccourcis ne concernent plus la mini-fenêtre.
      if (this.view === view) this.shortcut(event, input)
    })
    wc.setWindowOpenHandler(({ url: target, disposition }) => {
      if (disposition === 'new-window') return { action: 'allow' }
      void this.app.mainWindow().newTab(target, { profileId: profile.id })
      return { action: 'deny' }
    })
    this.layout()
    wc.loadURL(url).catch(() => {})
    // La page reçoit le clavier : sans focus, les raccourcis iraient à la fenêtre principale.
    wc.focus()
  }

  private favicon: string | undefined

  owns(wc: WebContents): boolean {
    return wc === this.win.webContents || wc === this.view?.webContents
  }

  private shortcut(event: Electron.Event, input: Electron.Input): void {
    if (input.type !== 'keyDown' || !input.meta) return
    const key = input.key.toLowerCase()
    if (key === 'o') {
      event.preventDefault()
      void this.expand()
    } else if (key === 'w') {
      event.preventDefault()
      this.win.close()
    } else if (key === 'c' && input.shift) {
      event.preventDefault()
      this.copy()
    } else if (key === 'r') {
      event.preventDefault()
      this.view?.webContents.reload()
    }
  }

  private layout(): void {
    if (!this.view) return
    const [width, height] = this.win.getContentSize()
    this.view.setBounds({ x: INSET, y: BAR_HEIGHT, width: width - INSET * 2, height: height - BAR_HEIGHT - INSET })
  }

  state(): LittleState | null {
    const wc = this.view?.webContents
    if (!wc || wc.isDestroyed()) return null
    const { name, icon, theme } = this.app.mainWindow().space
    return {
      url: wc.getURL() || this.url,
      title: wc.getTitle(),
      favicon: this.favicon,
      loading: wc.isLoading(),
      canGoBack: wc.navigationHistory.canGoBack(),
      canGoForward: wc.navigationHistory.canGoForward(),
      space: { name, icon, theme },
      canChooseSpace: this.app.state.spaces.length > 1,
      block: this.app.screenTime.blockFor(wc.getURL() || this.url),
    }
  }

  broadcast(): void {
    const state = this.state()
    if (!state || this.win.isDestroyed()) return
    this.hold(!!state.block)
    this.win.webContents.send('ui:little', state)
  }

  // ── Temps d'écran ───────────────────────────────────────────────────────

  trackedPages(): TrackedPage[] {
    const wc = this.view?.webContents
    if (!wc || wc.isDestroyed() || this.win.isDestroyed()) return []
    return [{ wc, shown: this.win.isVisible() && !this.win.isMinimized(), focused: this.win.isFocused(), favicon: this.favicon }]
  }

  /** Après un relevé ou un changement de limite. */
  syncBlock(): void {
    const wc = this.view?.webContents
    if (!wc || wc.isDestroyed() || this.win.isDestroyed()) return
    if (this.hold(!!this.app.screenTime.blockFor(wc.getURL() || this.url))) this.broadcast()
  }

  /** Masque la page (l'interface affiche l'écran de blocage à sa place) ou la rend. */
  private hold(blocked: boolean): boolean {
    if (!this.view || !holdPage(this.view, blocked)) return false
    // Le clavier suit ce qui est affiché, sans ramener la fenêtre devant une autre app.
    if (this.win.isFocused()) (blocked ? this.win.webContents : this.view.webContents).focus()
    return true
  }

  private copy(): void {
    const url = this.view?.webContents.getURL()
    if (url) clipboard.writeText(url)
  }

  /** Menu des Spaces, sous le bouton : la page s'ouvre dans celui qu'on choisit. */
  private chooseSpace(x: number, y: number): void {
    const suggested = this.app.mainWindow().spaceId
    const menu = Menu.buildFromTemplate(
      this.app.state.spaces.map((space) => ({
        // Les icônes intégrées sont dessinées par l'UI : un menu natif n'affiche que les emojis.
        label: space.icon && !space.icon.startsWith('icon:') ? `${space.icon}  ${space.name}` : space.name,
        type: 'checkbox' as const,
        checked: space.id === suggested,
        click: () => void this.expand(space.id),
      })),
    )
    menu.popup({ window: this.win, x: Math.round(x), y: Math.round(y) })
  }

  /** Bascule la page en onglet du Space choisi (par défaut, celui de la fenêtre principale). */
  async expand(spaceId: Id = this.app.mainWindow().spaceId): Promise<void> {
    const view = this.view
    const profile = this.profile
    if (!view || !profile || this.expanding) return
    this.expanding = true
    const target = this.app.windowForSpace(spaceId)
    const url = view.webContents.getURL() || this.url
    if (getSpace(this.app.state, spaceId)?.profileId === profile.id) {
      this.view = null
      this.win.contentView.removeChildView(view)
      await target.adoptPage(view, profile, { spaceId, url })
    } else {
      // Autre profil : une page ne change pas de session, on la recharge avec les connexions de ce profil.
      await target.newTab(url, { spaceId })
    }
    target.win.show()
    target.win.focus()
    if (!this.win.isDestroyed()) this.win.close()
  }

  async dispatch(action: LittleAction): Promise<void> {
    const wc = this.view?.webContents
    switch (action.type) {
      case 'little.expand':
        await this.expand()
        break
      case 'little.back':
        wc?.navigationHistory.goBack()
        break
      case 'little.forward':
        wc?.navigationHistory.goForward()
        break
      case 'little.reload':
        wc?.reload()
        break
      case 'little.copy':
        this.copy()
        break
      case 'little.extend': {
        const block = this.state()?.block
        if (block) this.app.screenTime.extend(block.host)
        this.app.checkScreenTime()
        break
      }
      case 'little.spaces':
        this.chooseSpace(action.x, action.y)
        break
    }
  }
}
