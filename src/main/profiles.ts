import { join } from 'node:path'
import { app, screen, session, type BrowserWindow, type Session, type WebContents, type WebFrameMain } from 'electron'
import { ElectronChromeExtensions, type ChromeExtensionOptions } from 'electron-chrome-extensions'
import { installChromeWebStore } from 'electron-chrome-web-store'
import type { ManifestAccess } from '../shared/extensionPermissions'
import { DEFAULT_PROFILE_ID, type Id } from '../shared/model'
import { installChromeIdentity } from './chromeIdentity'
import { installPermissionHandler } from './permissions'

export interface ProfileContext {
  id: Id
  session: Session
  /** Absent en navigation privée (pas d'extensions). */
  extensions?: ElectronChromeExtensions
}

/** Callbacks des API chrome.tabs / chrome.windows, branchés sur le navigateur. */
export type ExtensionHooks = Pick<ChromeExtensionOptions, 'createTab' | 'selectTab' | 'removeTab' | 'createWindow'>

/** Extension que l'utilisateur vient de demander à installer depuis le Chrome Web Store. */
export interface ExtensionInstallRequest {
  localizedName: string
  manifest: { name?: string } & ManifestAccess
  /** Page du Web Store d'où vient la demande. */
  frame: WebFrameMain
}

export function partitionOf(profileId: Id): string {
  return `persist:profile-${profileId}`
}

/**
 * Correctifs de compatibilité injectés dans les pages (voir src/preload/compat.ts) :
 * entre autres les objets window.chrome que Google vérifie avant d'accepter une connexion.
 * À poser sur toute session de navigation, navigation privée comprise.
 */
export function installCompatPreload(ses: Session): void {
  const compatPreload = join(__dirname, '../preload/compat.js')
  ses.registerPreloadScript({ id: 'browsy-compat-frame', type: 'frame', filePath: compatPreload })
  ses.registerPreloadScript({ id: 'browsy-compat-sw', type: 'service-worker', filePath: compatPreload })
}

/** Dossier d'extensions d'un profil ; le profil par défaut garde le dossier historique (« Extensions/ »). */
export function extensionsPathOf(profileId: Id): string {
  return profileId === DEFAULT_PROFILE_ID
    ? join(app.getPath('userData'), 'Extensions')
    : join(app.getPath('userData'), 'Profiles', profileId, 'Extensions')
}

/**
 * Une session Electron par profil : cookies, stockage et extensions isolés.
 */
export class Profiles {
  private readonly contexts = new Map<Id, Promise<ProfileContext>>()

  constructor(
    private readonly hooks: (profileId: Id) => ExtensionHooks,
    /** Demande à l'utilisateur s'il veut vraiment installer l'extension. */
    private readonly confirmInstall: (request: ExtensionInstallRequest) => Promise<boolean>,
  ) {}

  get(profileId: Id): Promise<ProfileContext> {
    let context = this.contexts.get(profileId)
    if (!context) {
      context = this.create(profileId)
      this.contexts.set(profileId, context)
    }
    return context
  }

  private async create(profileId: Id): Promise<ProfileContext> {
    const ses = session.fromPartition(partitionOf(profileId))
    installChromeIdentity(ses)
    installPermissionHandler(ses)

    const extensions = new ElectronChromeExtensions({ session: ses, ...this.hooks(profileId) })
    extensions.on('browser-action-popup-created', setUpExtensionPopup)
    // Après le preload de la lib : correctifs de compatibilité (voir src/preload/compat.ts).
    installCompatPreload(ses)

    if (process.env.BROWSY_DEBUG_SW === '1') {
      ses.serviceWorkers.on('console-message', (_event, details) => {
        console.log(`[sw] ${details.sourceUrl}:${details.lineNumber} ${details.message}`)
      })
    }

    await installChromeWebStore({
      session: ses,
      allowUnpackedExtensions: true,
      extensionsPath: extensionsPathOf(profileId),
      beforeInstall: async (details) => ({ action: (await this.confirmInstall(details)) ? 'allow' : 'deny' }),
    })
    return { id: profileId, session: ses, extensions }
  }

  /** Retrouve le profil d'un webContents (onglet, popup d'extension…). */
  async profileOf(wc: WebContents): Promise<Id | undefined> {
    for (const [id, context] of this.contexts) if ((await context).session === wc.session) return id
    return undefined
  }
}

/** Popup d'extension (PopupView d'electron-chrome-extensions) : ce que Browsy en utilise. */
interface ExtensionPopup {
  browserWindow?: BrowserWindow
  on(event: 'will-move', listener: (position: { x: number; y: number }) => void): void
}

/** Durée du fondu d'apparition d'un popup d'extension : discret, comme un menu macOS. */
const POPUP_FADE_MS = 140

/**
 * Popup d'extension (coins arrondis : voir patches/electron-chrome-extensions).
 * - Il apparaît en fondu, une fois sa taille connue.
 * - La lib le place d'après l'ancre sans regarder l'écran : un popup large (LastPass, 400 px)
 *   ancré près du bord en sortirait. On le ramène dans la zone utile de l'écran de l'ancre.
 */
function setUpExtensionPopup(popup: ExtensionPopup): void {
  const win = popup.browserWindow
  if (win && !win.isDestroyed()) {
    win.setOpacity(0)
    win.once('show', () => fadeIn(win))
  }
  popup.on('will-move', (position) => {
    const win = popup.browserWindow
    if (!win || win.isDestroyed()) return
    const { width, height } = win.getBounds()
    const area = screen.getDisplayNearestPoint(position).workArea
    const margin = 8
    position.x = Math.max(area.x + margin, Math.min(position.x, area.x + area.width - width - margin))
    position.y = Math.max(area.y + margin, Math.min(position.y, area.y + area.height - height - margin))
  })
}

function fadeIn(win: BrowserWindow): void {
  const start = Date.now()
  const timer = setInterval(() => {
    if (win.isDestroyed()) return clearInterval(timer)
    const t = Math.min(1, (Date.now() - start) / POPUP_FADE_MS)
    win.setOpacity(1 - (1 - t) ** 3)
    if (t === 1) clearInterval(timer)
  }, 16)
}
