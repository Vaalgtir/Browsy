import type { ChangelogEntry } from './changelog'
import type { Layout, Rect } from './layout'
import type { Id, LiveTab, PersistedState, Settings, SpaceTheme, TabLocation } from './model'
import type { ScreenTimeWeek, SiteBlock, SiteUsage } from './screenTime'
import type { PermissionDecision, PermissionDecisions, PermissionIcon, SitePermission } from './sitePermissions'

/** État envoyé à l'UI (sidebar, sidebar flottante, overlay). Propre à chaque fenêtre. */
export interface UiState {
  persisted: PersistedState
  /** Space affiché dans cette fenêtre. */
  spaceId: Id
  /** Fenêtre de navigation privée. */
  isPrivate: boolean
  /** Onglets avec un média en cours (contrôles dans la sidebar), hors onglet affiché. */
  mediaTabIds: Id[]
  live: Record<Id, LiveTab>
  activeTabId: Id | null
  /** Onglets affichés (plusieurs en Split View). */
  shownTabIds: Id[]
  sidebarVisible: boolean
  fullscreen: boolean
  layout: Layout
  /** Developer Mode actif pour l'onglet affiché. */
  devMode: boolean
  downloads: DownloadInfo[]
  /** Partition de session du profil actif (pour les boutons d'extensions). */
  partition: string
  update: UpdateState
  /** Onglets affichés dont le site a atteint sa limite de temps d'écran, et leur place dans la fenêtre. */
  blocked: { tabId: Id; block: SiteBlock; rect: Rect }[]
  /** Même chose pour la page ouverte dans Peek. */
  peekBlock: SiteBlock | null
}

/**
 * Mise à jour de Browsy depuis les releases GitHub.
 * idle : rien de connu ; available : une version plus récente existe ; updated : premier lancement après une mise à jour.
 */
export type UpdateStatus = 'idle' | 'checking' | 'up-to-date' | 'available' | 'downloading' | 'installing' | 'updated'

export interface UpdateState {
  current: string
  /** Browsy.app installé (null en développement). */
  installPath: string | null
  /** Pourquoi la mise à jour automatique est impossible (développement, app lancée depuis le dossier de téléchargement…). */
  cannotInstall: string | null
  status: UpdateStatus
  /** Dernière version publiée, et ses notes depuis la version installée (après une mise à jour : les notes des versions reçues). */
  latest: { version: string; notes: ChangelogEntry[]; pageUrl: string } | null
  /** Téléchargement, de 0 à 1. */
  progress: number
  /** Échec de la dernière vérification ou installation. */
  error: string | null
  checkedAt: number | null
  /** Pop-up fermée par l'utilisateur. */
  dismissed: boolean
  /** Version de Chromium embarquée, vérifiée en même temps que Browsy. */
  chromium: ChromiumState
}

/**
 * Chromium embarqué par Browsy (via Electron), comparé aux releases stables d'Electron :
 * pour intégrer un Chromium plus récent et ses correctifs de sécurité, Browsy doit passer à cette version d'Electron.
 */
export interface ChromiumState {
  /** Chromium embarqué. */
  current: string
  /** Electron qui le fournit. */
  electron: string
  /** Release stable d'Electron qui embarque un Chromium plus récent (null : à jour, ou pas encore vérifié). */
  upgrade: { electron: string; chrome: string; date: string; pageUrl: string } | null
  /** Dernière version stable de Chrome pour macOS, à titre indicatif : Electron la suit avec un décalage. */
  chromeStable: string | null
  checking: boolean
  checkedAt: number | null
  error: string | null
  /** Pop-up Chromium fermée ; elle revient pour un Chromium plus récent. */
  dismissed: boolean
}

export interface DownloadInfo {
  id: string
  filename: string
  path: string
  state: 'progressing' | 'completed' | 'cancelled' | 'interrupted'
  receivedBytes: number
  totalBytes: number
  startedAt: number
}

/** Actions déclenchées depuis l'UI, exécutées par le process main. */
export type BrowserAction =
  | { type: 'tab.new'; url?: string }
  | { type: 'tab.select'; id: Id }
  | { type: 'tab.close'; id: Id }
  | { type: 'tab.navigate'; id: Id; input: string }
  | { type: 'tab.back'; id: Id }
  | { type: 'tab.forward'; id: Id }
  | { type: 'tab.reload'; id: Id }
  | { type: 'tab.resetToPinned'; id: Id }
  | { type: 'tab.toggleMute'; id: Id }
  | { type: 'tab.move'; id: Id; to: TabLocation; index: number }
  | { type: 'tab.rename'; id: Id; title: string }
  | { type: 'tab.contextMenu'; id: Id }
  | { type: 'tab.copyUrl'; id?: Id; markdown?: boolean }
  | { type: 'toast.dismiss' }
  | { type: 'tab.devtools'; id: Id }
  | { type: 'split.create'; ids: Id[] }
  | { type: 'split.dissolve'; id: Id }
  | { type: 'folder.new'; spaceId: Id }
  | { type: 'folder.toggle'; spaceId: Id; id: Id }
  | { type: 'folder.rename'; spaceId: Id; id: Id; title: string }
  | { type: 'folder.move'; spaceId: Id; id: Id; parentId?: Id; index: number }
  | { type: 'folder.contextMenu'; spaceId: Id; id: Id }
  | { type: 'space.select'; id: Id }
  | { type: 'space.new' }
  | { type: 'space.update'; id: Id; name?: string; icon?: string; theme?: SpaceTheme; archiveAfterHours?: number | null }
  | { type: 'space.contextMenu'; id: Id }
  | { type: 'space.newMenu' }
  | { type: 'today.clear'; spaceId: Id }
  | { type: 'download.open'; id: string }
  | { type: 'download.reveal'; id: string }
  | { type: 'download.clear' }
  | { type: 'devMode.toggle'; host: string }
  | { type: 'settings.update'; patch: Partial<Settings> }
  | { type: 'ui.sidebarWidth'; width: number; commit?: boolean }
  | { type: 'ui.toggleSidebar' }
  | { type: 'ui.commandBar'; mode: CommandBarMode }
  | { type: 'ui.siteControls'; anchor: Rect }
  /** Position du bouton des contrôles du site, sous lequel s'ouvrent les demandes d'autorisation. */
  | { type: 'ui.siteControlsAnchor'; anchor: Rect }
  | { type: 'ui.openSettings' }
  | { type: 'archive.restore'; index: number }
  | { type: 'history.open'; url: string }
  | { type: 'media.toggle'; id: Id }
  | { type: 'ui.themeEditor'; spaceId: Id; anchor?: Rect }
  | { type: 'profile.create'; name: string }
  | { type: 'profile.rename'; id: Id; name: string }
  | { type: 'profile.delete'; id: Id }
  | { type: 'arc.import' }
  | { type: 'command.run'; id: string }
  | { type: 'browser.setDefault' }
  | { type: 'update.check' }
  | { type: 'update.install' }
  | { type: 'update.dismiss' }
  /** Réglages › À propos (nouveautés). */
  | { type: 'update.notes' }
  /** Limite de temps d'écran d'un domaine, en minutes par jour (null : la retirer). */
  | { type: 'screenTime.setLimit'; host: string; minutes: number | null }
  /** Limite atteinte : 15 minutes de plus aujourd'hui. */
  | { type: 'screenTime.extend'; host: string }
  /** Durée de conservation des relevés, en jours (0 : sans limite). */
  | { type: 'screenTime.setRetention'; days: number }
  | { type: 'screenTime.clear' }
  /** Autorisation d'un site (null : redemander). */
  | { type: 'site.permission'; key: string; decision: PermissionDecision | null }
  /** Oublie toutes les autorisations d'un site. */
  | { type: 'site.forgetPermissions'; origin: string }
  /** Hauteur du contenu de la pop-up de mise à jour, pour que sa vue l'épouse. */
  | { type: 'update.fit'; height: number }

export type CommandBarMode = 'new-tab' | 'edit-url'

export interface Suggestion {
  kind: 'tab' | 'history' | 'search' | 'url' | 'command'
  title: string
  subtitle?: string
  url?: string
  tabId?: Id
  favicon?: string
  /** Identifiant de commande (kind = command). */
  command?: string
  /** Texte complet à proposer en complétion inline dans le champ (première suggestion seulement). */
  autocomplete?: string
}

/** Extension du profil affiché qui a un bouton d'action (icône, popup). */
export interface ExtensionInfo {
  id: string
  name: string
}

/** Contenu du menu « Contrôles du site ». */
export interface SiteInfo {
  tabId: Id
  url: string
  host: string
  origin: string
  secure: boolean
  zoom: number
  devMode: boolean
  permissions: SitePermission[]
  /** Temps passé aujourd'hui (null : page interne ou navigation privée). */
  screenTime: SiteUsage | null
}

/** Image d'une page affichée derrière Peek, et sa place dans la fenêtre. */
export interface PeekBackdrop {
  rect: Rect
  src: string
}

/** Onglet proposé par le sélecteur ⌃Tab. `thumbnail` : dernière image connue de la page (data URL). */
export interface SwitcherTab {
  id: Id
  title: string
  url: string
  favicon?: string
  thumbnail?: string
}

/** Boîte de dialogue de Browsy (confirmation, message), à la place des dialogues de macOS. */
export interface DialogSpec {
  title: string
  detail?: string
  icon?: 'warning' | 'info' | 'check'
  /** Dans l'ordre d'affichage, de gauche à droite. */
  buttons: { label: string; kind?: 'primary' | 'danger' }[]
  /** Bouton choisi par Échap ou un clic à côté. */
  cancelIndex: number
}

export interface DialogRequest extends DialogSpec {
  id: number
}

/** Ce que l'overlay affiche. */
export type OverlayState =
  | { kind: 'hidden' }
  | { kind: 'command-bar'; mode: CommandBarMode; initial: string; tabId: Id | null }
  | { kind: 'find'; tabId: Id; matches: number; activeMatch: number }
  /** `anchor` : bouton des contrôles dans la fenêtre, où s'ancrent aussi les popups d'extensions. */
  | { kind: 'site-controls'; site: SiteInfo; extensions: ExtensionInfo[]; partition: string; anchor: Rect; theme: SpaceTheme }
  | { kind: 'theme-editor'; spaceId: Id }
  /** Confirmation ou message, au centre de la fenêtre. */
  | { kind: 'dialog'; dialog: DialogRequest }
  /** Demande d'autorisation d'un site (caméra, micro…), ancrée sous la barre d'adresse. */
  | { kind: 'permission'; requestId: number; host: string; label: string; icon: PermissionIcon; theme: SpaceTheme }
  /** `backdrop` : capture des pages affichées derrière Peek, floutée par l'overlay (une vue web ne se floute pas en CSS). */
  | { kind: 'peek'; url: string; title: string; loading: boolean; backdrop?: PeekBackdrop[] }
  /** Sélecteur ⌃Tab, affiché tant que ⌃ reste enfoncé ; `index` : onglet en surbrillance. */
  | { kind: 'tab-switcher'; tabs: SwitcherTab[]; index: number }

/** Actions propres à l'overlay. */
export type OverlayAction =
  | { type: 'overlay.close' }
  /** Hauteur du contenu d'un menu ancré (contrôles du site), pour que la vue l'épouse. */
  | { type: 'overlay.fit'; height: number }
  | { type: 'commandBar.submit'; input: string; suggestion?: Suggestion }
  | { type: 'find.query'; text: string; forward: boolean; findNext: boolean }
  | { type: 'site.zoom'; tabId: Id; delta: number }
  /** Menu d'une autorisation du site : demander, autoriser, bloquer. */
  | { type: 'site.permissionMenu'; tabId: Id; key: string }
  | { type: 'site.clearData'; tabId: Id }
  /** Bouton choisi dans une boîte de dialogue (overlay ou fenêtre de réglages). */
  | { type: 'dialog.answer'; id: number; index: number }
  /** Réponse au pop-up d'autorisation ; `remember` : décision gardée pour ce site. */
  | { type: 'permission.answer'; requestId: number; decision: PermissionDecision; remember: boolean }
  /** Menu « … » des contrôles du site : effacer les données, réglages de Browsy. */
  | { type: 'site.moreMenu'; tabId: Id }
  /** Menu des limites de temps d'écran du site. */
  | { type: 'screenTime.limitMenu'; tabId: Id }
  | { type: 'peek.expand' }
  | { type: 'peek.close' }
  /** Clic sur un onglet du sélecteur ⌃Tab. */
  | { type: 'tabSwitcher.select'; tabId: Id }

/** Événements ponctuels envoyés à la sidebar. */
export type UiEvent =
  | { type: 'rename-space'; id: Id }
  | { type: 'rename-folder'; spaceId: Id; id: Id }
  | { type: 'rename-tab'; id: Id }
  | { type: 'floating-show' }
  | { type: 'open-library'; tab: 'downloads' | 'archive' | 'history' }
  /** Fenêtre de réglages : afficher une section (« import »…). */
  | { type: 'settings-section'; section: string }

/** Trajet de l'icône d'un téléchargement qui vient de démarrer. */
export interface DownloadFlight {
  id: number
  from: { x: number; y: number }
  to: { x: number; y: number }
}

/** Petite notification (« Lien copié »). */
export interface Toast {
  id: number
  message: string
  detail?: string
  /** QR code du lien (SVG), affiché au second ⌘⇧C. */
  qr?: string
}

export interface HistoryItem {
  url: string
  title: string
  lastVisitAt: number
}

export interface CommandInfo {
  id: string
  label: string
  menu: string
  accelerator?: string
}

/** État d'une mini-fenêtre (Little Arc). */
export interface LittleState {
  url: string
  title: string
  favicon?: string
  loading: boolean
  canGoBack: boolean
  canGoForward: boolean
  /** Space proposé pour ouvrir la page : il donne aussi ses couleurs à la fenêtre. */
  space: { name: string; icon: string; theme: SpaceTheme }
  /** Plusieurs Spaces : on peut en choisir un autre. */
  canChooseSpace: boolean
  /** Limite de temps d'écran atteinte pour ce site. */
  block: SiteBlock | null
}

export type LittleAction = { type: 'little.expand' } | { type: 'little.back' } | { type: 'little.forward' } | { type: 'little.reload' } | { type: 'little.copy' } | { type: 'little.extend' } | { type: 'little.spaces'; x: number; y: number }

// ── Import depuis un autre navigateur ──────────────────────────────────────

/** Navigateurs dont on sait importer les données (Arc seulement pour l'instant). */
export type ImportSourceId = 'arc'

export interface ImportSource {
  id: ImportSourceId
  name: string
  /** Données trouvées sur ce Mac. */
  available: boolean
  /** Icône de l'application (data URL), si elle est installée. */
  icon?: string
}

/** Catégories de données à importer. */
export interface ImportOptions {
  spaces: boolean
  favorites: boolean
  extensions: boolean
  linkRules: boolean
  devMode: boolean
}

/** Quantités par catégorie (aperçu avant import, ou bilan après). */
export type ImportCounts = Record<keyof ImportOptions, number> & { pinned: number }

export type ImportResult = { ok: true; counts: ImportCounts } | { ok: false; error: string }

export interface UiApi {
  dispatch(action: BrowserAction | OverlayAction | LittleAction): Promise<void>
  getState(): Promise<UiState>
  onState(listener: (state: UiState) => void): () => void
  onEvent(listener: (event: UiEvent) => void): () => void
  suggest(query: string): Promise<Suggestion[]>
  getOverlay(): Promise<OverlayState>
  onOverlay(listener: (overlay: OverlayState) => void): () => void
  onToast(listener: (toast: Toast | null) => void): () => void
  onStatus(listener: (url: string) => void): () => void
  /** Vol d'un téléchargement vers la Library (coordonnées de la vue « fly »). */
  onFly(listener: (flight: DownloadFlight) => void): () => void
  searchHistory(query: string): Promise<HistoryItem[]>
  commands(): Promise<CommandInfo[]>
  /** Temps d'écran de la semaine qui commence ce lundi (« 2026-12-28 »), et de la précédente. */
  screenTime(weekStart: string): Promise<ScreenTimeWeek>
  /** Autorisations mémorisées de tous les sites. */
  permissionDecisions(): Promise<PermissionDecisions>
  getLittle(): Promise<LittleState | null>
  onLittle(listener: (state: LittleState) => void): () => void
  importSources(): Promise<ImportSource[]>
  /** Ce que contient le navigateur source, sans rien importer. */
  importPreview(source: ImportSourceId): Promise<ImportResult>
  runImport(source: ImportSourceId, options: ImportOptions): Promise<ImportResult>
  /** Demande confirmation, puis efface tout et relance Browsy. false si annulé. */
  reset(): Promise<boolean>
  /** Ferme l'onboarding ; decline : ne plus proposer l'import au lancement. */
  closeOnboarding(decline: boolean): Promise<void>
  /** Boîte de dialogue à afficher dans la fenêtre de réglages (null : la fermer). */
  onDialog(listener: (dialog: DialogRequest | null) => void): () => void
}
