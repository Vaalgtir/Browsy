import { Menu, MenuItem, WebContentsView, clipboard, type BrowserWindow } from 'electron'
import { computeLayout, roundRect, splitPanes, type Layout, type LayoutInput } from '../shared/layout'
import { isLinkClick, type PageClick } from '../shared/links'
import type { Id, LiveTab } from '../shared/model'
import { isHeld } from './pageHold'
import type { ProfileContext } from './profiles'

export interface TabViewEvents {
  /** URL, titre ou favicon ont changé. */
  onRecordChange(id: Id, patch: { url?: string; title?: string; favicon?: string }): void
  /** Navigation terminée (pour l'historique). */
  onVisit(id: Id, url: string, title: string): void
  onLiveChange(): void
  /** La page veut ouvrir un nouvel onglet (target=_blank, clic molette…). */
  onOpenTab(fromId: Id, url: string, background: boolean): void
  /** La page a ouvert un onglet qu'elle continue de piloter (window.open) : cette vue l'affiche déjà. */
  onAdoptTab(fromId: Id, view: WebContentsView, profile: ProfileContext, url: string, background: boolean): void
  onFoundInPage(id: Id, matches: number, activeMatch: number): void
  onClosedByPage(id: Id): void
  /** Survol d'un lien dans la page (chaîne vide : plus de survol). */
  onHoverLink(id: Id, url: string): void
  onFocusTab(id: Id): void
  /** Une page entre en plein écran (vidéo…) ou en sort. */
  onPageFullscreen(id: Id, fullscreen: boolean): void
  searchUrl(query: string): string
  /** Lien d'un onglet épinglé ou favori vers un autre site : ouvert dans Peek plutôt que dans l'onglet. */
  shouldPeek(id: Id, url: string): boolean
  onPeek(id: Id, url: string): void
}

interface Entry {
  view: WebContentsView
  profile: ProfileContext
  /** Fenêtre qui affiche l'onglet : change quand l'onglet passe dans une autre fenêtre. */
  owner: TabViews
  /** Dernier clic dans la page (coordonnées de la vue) : départ de l'animation d'un téléchargement. */
  pointer?: { x: number; y: number; at: number }
  /** Lien actuellement survolé, et dernier clic : distinguent un lien cliqué d'une redirection de la page. */
  hovered: string
  click?: PageClick
  /** Page qui n'a pas pu s'afficher (chargement échoué, processus arrêté) : rechargée au prochain affichage. */
  broken?: string
  crashedAt?: number
}

/** Une page qui plante de nouveau dans ce délai n'est plus relancée d'office (boucle). */
const CRASH_LOOP_MS = 10_000
/** Chargement interrompu par un autre (redirection, arrêt) : ce n'est pas un échec. */
const ERR_ABORTED = -3

/** Au-delà, le clic est trop ancien pour avoir lancé le téléchargement : l'animation part du centre de la page. */
const POINTER_FRESH_MS = 5000

/**
 * La lib d'extensions associe chaque onglet à une fenêtre à son ajout, et son retrait
 * déclenche la fermeture de l'onglet : pour un déplacement, on met à jour l'association.
 */
function moveExtensionTab(profile: ProfileContext, wc: Electron.WebContents, win: BrowserWindow): void {
  const store = (profile.extensions as unknown as { ctx?: { store?: { tabToWindow: Map<unknown, unknown>; addWindow(w: unknown): void } } })?.ctx?.store
  if (!store) return
  store.tabToWindow.set(wc, win)
  store.addWindow(win)
}

/**
 * Vues web des onglets. Une vue n'est créée qu'au premier affichage de l'onglet
 * et peut être déchargée (fermeture d'un onglet épinglé, archivage).
 * Plusieurs vues peuvent être affichées côte à côte (Split View).
 */
export class TabViews {
  private readonly views = new Map<Id, Entry>()
  /** Erreurs et avertissements de la console par onglet, remis à zéro à chaque navigation. */
  private readonly consoleCounts = new Map<Id, { errors: number; warnings: number }>()
  private shownIds: Id[] = []
  private shownSizes: number[] = []
  private focusedId: Id | null = null
  /** Onglet dont la page est en plein écran (API Fullscreen) : il couvre toute la fenêtre. */
  private fullscreenId: Id | null = null
  private layoutInput: Omit<LayoutInput, 'width' | 'height'> = {
    sidebarVisible: true,
    sidebarWidth: 260,
    position: 'left',
    fullscreen: false,
    devBar: false,
  }

  constructor(
    private readonly win: BrowserWindow,
    readonly events: TabViewEvents,
  ) {
    win.on('resize', () => this.layout())
  }

  has(id: Id): boolean {
    return this.views.has(id)
  }

  get(id: Id): WebContentsView | undefined {
    return this.views.get(id)?.view
  }

  get shown(): Id[] {
    return this.shownIds
  }

  /** Une page affichée est-elle en plein écran ? */
  get pageFullscreen(): boolean {
    return !!this.fullscreenId && this.shownIds.includes(this.fullscreenId)
  }

  ids(): Id[] {
    return [...this.views.keys()]
  }

  /** Crée la vue si besoin, puis charge l'URL. */
  ensure(id: Id, url: string, profile: ProfileContext): WebContentsView {
    const existing = this.views.get(id)
    if (existing) return existing.view
    const view = new WebContentsView({
      webPreferences: { session: profile.session, sandbox: true, contextIsolation: true, nodeIntegration: false },
    })
    view.setBackgroundColor('#ffffff')
    const entry: Entry = { view, profile, owner: this, hovered: '' }
    this.views.set(id, entry)
    profile.extensions?.addTab(view.webContents, this.win)
    this.wire(id, entry)
    view.webContents.loadURL(url)
    return view
  }

  /** Prend en charge une vue déjà chargée (Peek, mini-fenêtre) comme onglet de cette fenêtre. */
  adoptView(id: Id, view: WebContentsView, profile: ProfileContext): void {
    const entry: Entry = { view, profile, owner: this, hovered: '' }
    view.setBackgroundColor('#ffffff')
    this.views.set(id, entry)
    profile.extensions?.addTab(view.webContents, this.win)
    moveExtensionTab(profile, view.webContents, this.win)
    this.wire(id, entry)
    this.events.onLiveChange()
  }

  /** Retire la vue de cette fenêtre sans la fermer (elle part dans une autre fenêtre). */
  release(id: Id): Entry | undefined {
    const entry = this.views.get(id)
    if (!entry) return undefined
    this.views.delete(id)
    if (this.shownIds.includes(id)) {
      this.win.contentView.removeChildView(entry.view)
      this.shownIds = this.shownIds.filter((x) => x !== id)
      if (this.focusedId === id) this.focusedId = this.shownIds[0] ?? null
      this.layout()
    }
    return entry
  }

  /** Accueille une vue venue d'une autre fenêtre. */
  adopt(id: Id, entry: Entry): void {
    entry.owner = this
    this.views.set(id, entry)
    moveExtensionTab(entry.profile, entry.view.webContents, this.win)
  }

  /** Identifiant de l'onglet affiché par ce webContents. */
  idOf(wc: Electron.WebContents): Id | undefined {
    for (const [id, entry] of this.views) if (entry.view.webContents === wc) return id
    return undefined
  }

  /**
   * Point de la fenêtre d'où part un téléchargement lancé par ce webContents :
   * le dernier clic dans la page s'il est récent, sinon le centre de la page.
   */
  downloadOrigin(wc: Electron.WebContents): { x: number; y: number } | undefined {
    const id = this.idOf(wc)
    if (!id || !this.shownIds.includes(id)) return undefined
    const entry = this.views.get(id)!
    const bounds = entry.view.getBounds()
    const pointer = entry.pointer && Date.now() - entry.pointer.at < POINTER_FRESH_MS ? entry.pointer : null
    return pointer ? { x: bounds.x + pointer.x, y: bounds.y + pointer.y } : { x: bounds.x + bounds.width / 2, y: bounds.y + bounds.height / 2 }
  }

  /** Toutes les vues (fermeture de la fenêtre). */
  destroyAll(): void {
    // Appelé sur 'closed' : la fenêtre est déjà détruite, on ne touche plus à son contentView ni au layout.
    if (!this.win.isDestroyed()) {
      for (const id of [...this.views.keys()]) this.destroy(id)
      return
    }
    // On vide d'abord : removeTab rappelle App.removeTab → closeTab, qui ne doit plus retrouver ces onglets
    // (sinon il touche à la fenêtre détruite et retire les onglets du jour de l'état).
    const entries = [...this.views.values()]
    this.views.clear()
    this.consoleCounts.clear()
    this.shownIds = []
    this.focusedId = null
    for (const entry of entries) {
      if (entry.view.webContents.isDestroyed()) continue
      entry.profile.extensions?.removeTab(entry.view.webContents)
      entry.view.webContents.close()
    }
  }

  /** Affiche un onglet, ou plusieurs côte à côte (Split View), et donne le focus à `focusId`. */
  show(ids: Id[], sizes: number[] = [], focusId: Id | null = ids[0] ?? null): void {
    const visible = ids.filter((id) => this.views.has(id))
    for (const id of this.shownIds) {
      if (!visible.includes(id)) {
        const entry = this.views.get(id)
        if (entry) this.win.contentView.removeChildView(entry.view)
      }
    }
    // Sous l'overlay et la sidebar flottante : les pages sont insérées juste au-dessus de l'UI (index 0).
    visible.forEach((id, i) => {
      if (!this.shownIds.includes(id)) this.win.contentView.addChildView(this.views.get(id)!.view, i)
    })
    this.shownIds = visible
    for (const id of visible) this.recover(this.views.get(id)!)
    // L'onglet en plein écran n'est plus affiché : on sort du plein écran de la page.
    if (this.fullscreenId && !visible.includes(this.fullscreenId)) {
      const left = this.fullscreenId
      const wc = this.views.get(left)?.view.webContents
      this.fullscreenId = null
      if (wc && !wc.isDestroyed()) void wc.executeJavaScript('document.fullscreenElement && document.exitFullscreen()', true).catch(() => {})
      this.events.onPageFullscreen(left, false)
    }
    this.shownSizes = sizes.length === visible.length ? sizes : visible.map(() => 1 / Math.max(1, visible.length))
    this.focusedId = focusId && visible.includes(focusId) ? focusId : (visible[0] ?? null)
    if (this.focusedId) {
      const entry = this.views.get(this.focusedId)!
      entry.profile.extensions?.selectTab(entry.view.webContents)
      // Page masquée par une limite de temps d'écran : le clavier va à l'interface (Browser.focusPage).
      if (!isHeld(entry.view.webContents)) entry.view.webContents.focus()
    }
    this.layout()
  }

  /** Recharge une page restée blanche (chargement échoué ou processus arrêté). */
  private recover(entry: Entry): void {
    const url = entry.broken
    if (!url || entry.view.webContents.isDestroyed()) return
    entry.broken = undefined
    entry.view.webContents.loadURL(url).catch(() => {})
  }

  destroy(id: Id): void {
    const entry = this.views.get(id)
    if (!entry) return
    this.views.delete(id)
    this.consoleCounts.delete(id)
    if (this.shownIds.includes(id)) {
      this.win.contentView.removeChildView(entry.view)
      this.shownIds = this.shownIds.filter((x) => x !== id)
      if (this.focusedId === id) this.focusedId = this.shownIds[0] ?? null
    }
    entry.profile.extensions?.removeTab(entry.view.webContents)
    if (!entry.view.webContents.isDestroyed()) entry.view.webContents.close()
    this.layout()
    this.events.onLiveChange()
  }

  setLayout(patch: Partial<Omit<LayoutInput, 'width' | 'height'>>): void {
    this.layoutInput = { ...this.layoutInput, ...patch }
    this.layout()
  }

  currentLayout(): Layout {
    const [width, height] = this.win.getContentSize()
    return computeLayout({ ...this.layoutInput, width, height })
  }

  layout(): void {
    const { page, radius } = this.currentLayout()
    const panes = splitPanes(page, this.shownSizes)
    const [width, height] = this.win.getContentSize()
    this.shownIds.forEach((id, i) => {
      const view = this.views.get(id)?.view
      if (!view) return
      // Page en plein écran : toute la fenêtre, par-dessus la sidebar et les autres panneaux.
      const full = id === this.fullscreenId
      view.setBorderRadius(full ? 0 : radius)
      view.setBounds(full ? { x: 0, y: 0, width, height } : roundRect(panes[i] ?? page))
    })
  }

  private setPageFullscreen(id: Id, fullscreen: boolean): void {
    if (fullscreen === (this.fullscreenId === id)) return
    if (!fullscreen && this.fullscreenId !== id) return
    this.fullscreenId = fullscreen ? id : null
    const entry = this.views.get(id)
    const index = this.shownIds.indexOf(id)
    if (entry && index >= 0) {
      const { webContents } = entry.view
      const hadFocus = webContents.isFocused()
      // Au premier plan pendant le plein écran, puis de retour à sa place sous l'overlay.
      this.win.contentView.removeChildView(entry.view)
      if (fullscreen) this.win.contentView.addChildView(entry.view)
      else this.win.contentView.addChildView(entry.view, index)
      // Retirer la vue lui fait perdre le clavier : sans cela, Espace ou les flèches n'atteignent plus le lecteur.
      // Seulement si elle l'avait : focus() ramènerait sinon la fenêtre devant une autre app.
      if (hadFocus && !isHeld(webContents)) webContents.focus()
    }
    this.layout()
    this.events.onPageFullscreen(id, fullscreen)
  }

  live(): Record<Id, LiveTab> {
    const result: Record<Id, LiveTab> = {}
    for (const [id, { view }] of this.views) {
      const wc = view.webContents
      result[id] = {
        loading: wc.isLoading(),
        canGoBack: wc.navigationHistory.canGoBack(),
        canGoForward: wc.navigationHistory.canGoForward(),
        audible: wc.isCurrentlyAudible(),
        // Coupé par une limite de temps d'écran : ce n'est pas un choix de l'utilisateur.
        muted: wc.isAudioMuted() && !isHeld(wc),
        consoleErrors: this.consoleCounts.get(id)?.errors ?? 0,
        consoleWarnings: this.consoleCounts.get(id)?.warnings ?? 0,
        zoom: wc.getZoomFactor(),
      }
    }
    return result
  }

  private wire(id: Id, entry: Entry): void {
    const { view } = entry
    const wc = view.webContents
    // Toujours la fenêtre propriétaire du moment : l'onglet peut changer de fenêtre.
    const ev = () => entry.owner.events
    const owner = () => entry.owner
    const live = () => ev().onLiveChange()
    wc.on('input-event', (_e, input) => {
      if (input.type !== 'mouseDown') return
      const { x, y } = input as Electron.MouseInputEvent
      entry.pointer = { x, y, at: Date.now() }
      entry.click = { link: entry.hovered, at: Date.now() }
    })
    wc.on('did-fail-load', (_e, code, _description, url, isMainFrame) => {
      if (isMainFrame && code !== ERR_ABORTED) entry.broken = url
    })
    wc.on('render-process-gone', (_e, { reason }) => {
      if (reason === 'clean-exit') return
      const looping = !!entry.crashedAt && Date.now() - entry.crashedAt < CRASH_LOOP_MS
      entry.crashedAt = Date.now()
      entry.broken = wc.getURL()
      // Onglet en arrière-plan : la page revient quand on l'affiche.
      if (owner().shownIds.includes(id) && !looping) setTimeout(() => owner().recover(entry), 0)
    })
    wc.on('did-start-loading', live)
    wc.on('did-stop-loading', live)
    wc.on('audio-state-changed', live)
    wc.on('zoom-changed', live)
    wc.on('page-title-updated', (_e, title) => ev().onRecordChange(id, { title }))
    wc.on('page-favicon-updated', (_e, favicons) => ev().onRecordChange(id, { favicon: favicons[0] }))
    const navigated = () => {
      ev().onRecordChange(id, { url: wc.getURL(), title: wc.getTitle() })
      live()
    }
    wc.on('console-message', (event) => {
      if (event.level !== 'error' && event.level !== 'warning') return
      const counts = owner().consoleCounts.get(id) ?? { errors: 0, warnings: 0 }
      if (event.level === 'error') counts.errors++
      else counts.warnings++
      owner().consoleCounts.set(id, counts)
      live()
    })
    wc.on('did-start-navigation', (details) => {
      if (details.isMainFrame && !details.isSameDocument) owner().consoleCounts.delete(id)
    })
    wc.on('will-navigate', (event) => {
      // Seulement un lien cliqué : une redirection de la page (reconnexion au rechargement…) reste dans l'onglet.
      if (event.isMainFrame && isLinkClick(entry.click, event.url) && ev().shouldPeek(id, event.url)) {
        event.preventDefault()
        ev().onPeek(id, event.url)
      }
    })
    wc.on('did-navigate', () => {
      entry.broken = undefined
      navigated()
      ev().onVisit(id, wc.getURL(), wc.getTitle())
    })
    wc.on('did-navigate-in-page', (_e, _url, isMainFrame) => isMainFrame && navigated())
    wc.on('found-in-page', (_e, result) => ev().onFoundInPage(id, result.matches, result.activeMatchOrdinal))
    wc.on('update-target-url', (_e, url) => {
      entry.hovered = url
      ev().onHoverLink(id, url)
    })
    wc.on('focus', () => ev().onFocusTab(id))
    wc.on('enter-html-full-screen', () => owner().setPageFullscreen(id, true))
    wc.on('leave-html-full-screen', () => owner().setPageFullscreen(id, false))
    wc.on('destroyed', () => {
      const current = owner()
      if (current.views.get(id) === entry) {
        current.views.delete(id)
        current.events.onClosedByPage(id)
      }
    })

    // target=_blank et clic molette → onglet (ou Peek) ; vraies popups (OAuth…) → fenêtre.
    wc.setWindowOpenHandler(({ url, disposition }) => {
      if (disposition === 'new-window') return { action: 'allow' }
      if (disposition === 'foreground-tab' && ev().shouldPeek(id, url)) {
        ev().onPeek(id, url)
        return { action: 'deny' }
      }
      const background = disposition === 'background-tab'
      return {
        action: 'allow',
        outlivesOpener: true,
        // On garde la page créée par Chromium : le site peut l'ouvrir vide puis y charger l'adresse
        // (portail Azure…), ce qui laisserait un onglet blanc si on en créait une autre.
        createWindow: (options) => {
          const { webContents: opened } = options as { webContents?: Electron.WebContents }
          const view = new WebContentsView(
            opened
              ? { webContents: opened }
              : { webPreferences: { session: entry.profile.session, sandbox: true, contextIsolation: true, nodeIntegration: false } },
          )
          ev().onAdoptTab(id, view, entry.profile, url, background)
          // ⌘clic et clic molette : Chromium n'a pas créé de page, on charge l'adresse nous-mêmes.
          if (!opened) view.webContents.loadURL(url).catch(() => {})
          return view.webContents
        },
      }
    })

    wc.on('context-menu', (_e, params) => owner().pageContextMenu(id, view, params))
  }

  pageContextMenu(id: Id, view: WebContentsView, params: Electron.ContextMenuParams): void {
    const wc = view.webContents
    const entry = this.views.get(id)
    const menu = new Menu()
    const add = (options: Electron.MenuItemConstructorOptions) => menu.append(new MenuItem(options))

    if (params.linkURL) {
      add({ label: 'Ouvrir le lien dans un nouvel onglet', click: () => this.events.onOpenTab(id, params.linkURL, true) })
      add({ label: "Copier l'adresse du lien", click: () => clipboard.writeText(params.linkURL) })
      add({ type: 'separator' })
    }
    if (params.mediaType === 'image' && params.srcURL) {
      add({ label: "Ouvrir l'image dans un nouvel onglet", click: () => this.events.onOpenTab(id, params.srcURL, true) })
      add({ label: "Copier l'image", click: () => wc.copyImageAt(params.x, params.y) })
      add({ label: "Enregistrer l'image…", click: () => wc.downloadURL(params.srcURL) })
      add({ type: 'separator' })
    }
    if (params.isEditable) {
      for (const suggestion of params.dictionarySuggestions.slice(0, 4)) {
        add({ label: suggestion, click: () => wc.replaceMisspelling(suggestion) })
      }
      if (params.dictionarySuggestions.length) add({ type: 'separator' })
      add({ role: 'undo', label: 'Annuler' })
      add({ role: 'redo', label: 'Rétablir' })
      add({ type: 'separator' })
      add({ role: 'cut', label: 'Couper' })
      add({ role: 'copy', label: 'Copier' })
      add({ role: 'paste', label: 'Coller' })
      add({ role: 'pasteAndMatchStyle', label: 'Coller sans mise en forme' })
      add({ role: 'selectAll', label: 'Tout sélectionner' })
      add({ type: 'separator' })
    } else if (params.selectionText) {
      const text = params.selectionText.trim().slice(0, 40)
      add({ role: 'copy', label: 'Copier' })
      add({ label: `Rechercher « ${text} »`, click: () => this.events.onOpenTab(id, this.events.searchUrl(params.selectionText), false) })
      add({ type: 'separator' })
    } else if (!params.linkURL && params.mediaType === 'none') {
      add({ label: 'Précédent', enabled: wc.navigationHistory.canGoBack(), click: () => wc.navigationHistory.goBack() })
      add({ label: 'Suivant', enabled: wc.navigationHistory.canGoForward(), click: () => wc.navigationHistory.goForward() })
      add({ label: 'Recharger', click: () => wc.reload() })
      add({ type: 'separator' })
    }

    const extensionItems = entry?.profile.extensions?.getContextMenuItems(wc, params) ?? []
    if (extensionItems.length) {
      extensionItems.forEach((item) => menu.append(item))
      add({ type: 'separator' })
    }
    add({ label: 'Afficher le code source', click: () => this.events.onOpenTab(id, `view-source:${wc.getURL()}`, false) })
    add({ label: "Inspecter l'élément", click: () => wc.inspectElement(params.x, params.y) })
    menu.popup({ window: this.win })
  }
}
