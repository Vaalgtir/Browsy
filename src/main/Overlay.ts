import type { BrowserWindow, WebContentsView } from 'electron'
import type { Rect } from '../shared/layout'
import type { OverlayState } from '../shared/ipc'
import { createUiView } from './floating'

/** Taille de la barre de recherche dans la page, ancrée en haut à droite du contenu. */
const FIND_BAR = { width: 380, height: 56, margin: 10 }
/**
 * Marges transparentes autour d'un menu ancré, dans sa vue : l'ombre portée doit y tenir entière,
 * sinon la vue la coupe net. À garder en phase avec `.popover` (styles.css) et POPOVER_INSET_Y (SiteControls).
 */
const POPOVER_MARGIN_X = 16
/** Taille des vues des menus ancrés sous la barre d'URL (marges d'ombre comprises). */
const POPOVER_WIDTH = 308 + 2 * POPOVER_MARGIN_X
/** Hauteur de départ des contrôles du site, avant que le menu ne mesure son contenu (`fit`). */
const SITE_CONTROLS_HEIGHT = 440
/** Contrôles du site : plus étroits que les autres menus, comme dans Arc. */
const SITE_CONTROLS_WIDTH = 264 + 2 * POPOVER_MARGIN_X
const THEME_EDITOR_HEIGHT = 520
/** Hauteur de départ d'une demande d'autorisation, avant mesure de son contenu. */
const PERMISSION_HEIGHT = 190
/**
 * Un clic sur le bouton d'un menu ouvert le ferme d'abord par perte de focus, puis arrive.
 * Dans ce délai, ce clic referme le menu (bascule) au lieu de le rouvrir et de rejouer son animation.
 */
const TOGGLE_WINDOW_MS = 500

/**
 * Vue transparente posée au-dessus de la page, pour ce qui doit la recouvrir :
 * Command bar, recherche dans la page, menu des contrôles du site, demandes d'autorisation.
 */
export class Overlay {
  readonly view: WebContentsView
  private state: OverlayState = { kind: 'hidden' }
  private attached = false
  private anchor: Rect | null = null
  /** Dernier menu ancré fermé par perte de focus, et quand. */
  private dismissed: { state: OverlayState; at: number } | null = null
  /** Hauteur mesurée par le menu affiché ; oubliée quand on change de menu. */
  private fitted: number | null = null

  constructor(
    private readonly win: BrowserWindow,
    private readonly cardBounds: () => Rect,
    private readonly onChange: (state: OverlayState) => void,
  ) {
    this.view = createUiView('overlay')
    win.on('resize', () => this.layout())
    // Les menus ancrés se ferment quand on clique ailleurs (comme un popover).
    this.view.webContents.on('blur', () => {
      if (this.state.kind === 'site-controls' || this.state.kind === 'theme-editor') {
        this.dismissed = { state: this.state, at: Date.now() }
        this.set({ kind: 'hidden' })
      }
    })
  }

  get current(): OverlayState {
    return this.state
  }

  set(state: OverlayState, anchor?: Rect): void {
    if (state.kind !== this.state.kind) this.fitted = null
    this.state = state
    if (anchor) this.anchor = anchor
    if (state.kind === 'hidden') {
      if (this.attached) this.win.contentView.removeChildView(this.view)
      this.attached = false
    } else {
      // Toujours au premier plan.
      this.win.contentView.addChildView(this.view)
      this.attached = true
      this.layout()
      this.view.webContents.focus()
    }
    this.onChange(state)
  }

  /**
   * Met à jour l'état affiché sans remettre l'overlay au premier plan ni lui donner le focus :
   * pour Peek, dont la vue web doit rester au-dessus de l'overlay (sinon le fond flouté la recouvre).
   */
  update(state: OverlayState): void {
    if (!this.attached || state.kind !== this.state.kind) return this.set(state)
    this.state = state
    this.onChange(state)
  }

  /**
   * Le bouton du menu `matches` vient d'être cliqué : vrai si ce menu est ouvert ou vient de se fermer
   * à cause de ce même clic. L'appelant le ferme alors (bascule), sans le rouvrir.
   */
  toggledOff(matches: (state: OverlayState) => boolean): boolean {
    if (matches(this.state)) return true
    const recent = this.dismissed && Date.now() - this.dismissed.at < TOGGLE_WINDOW_MS && matches(this.dismissed.state)
    this.dismissed = null
    return !!recent
  }

  /** Le menu ancré a mesuré son contenu : la vue prend cette hauteur (dans la limite de la fenêtre). */
  fit(height: number): void {
    if ((this.state.kind !== 'site-controls' && this.state.kind !== 'permission') || !Number.isFinite(height) || height <= 0) return
    this.fitted = Math.ceil(height)
    this.layout()
  }

  layout(): void {
    if (!this.attached) return
    const [width, height] = this.win.getContentSize()
    if (this.state.kind === 'find') {
      const card = this.cardBounds()
      this.view.setBounds({
        x: card.x + card.width - FIND_BAR.width - FIND_BAR.margin,
        y: card.y + FIND_BAR.margin,
        width: FIND_BAR.width,
        height: FIND_BAR.height,
      })
    } else if (this.state.kind === 'site-controls' || this.state.kind === 'theme-editor' || this.state.kind === 'permission') {
      const a = this.anchor ?? { x: 20, y: 40, width: 0, height: 0 }
      const wanted =
        this.state.kind === 'theme-editor'
          ? THEME_EDITOR_HEIGHT
          : (this.fitted ?? (this.state.kind === 'permission' ? PERMISSION_HEIGHT : SITE_CONTROLS_HEIGHT))
      // L'éditeur de thème s'ouvre à côté de la sidebar ; les menus, sous leur bouton.
      const top = this.state.kind === 'theme-editor' ? Math.max(8, Math.min(Math.round(a.y - 20), height - wanted - 8)) : Math.round(a.y + a.height - 2)
      // Le bord du menu (et non de la vue) tombe à ~22 px à gauche du centre du bouton.
      const x = Math.max(4 - POPOVER_MARGIN_X, Math.round(a.x + a.width / 2 - 22 - POPOVER_MARGIN_X))
      const viewWidth = this.state.kind === 'site-controls' ? SITE_CONTROLS_WIDTH : POPOVER_WIDTH
      this.view.setBounds({ x: Math.min(x, width - viewWidth + POPOVER_MARGIN_X - 4), y: top, width: viewWidth, height: Math.max(120, Math.min(wanted, height - top - 8)) })
    } else {
      this.view.setBounds({ x: 0, y: 0, width, height })
    }
  }
}
