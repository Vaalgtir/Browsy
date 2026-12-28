import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { app, ipcMain, session, type WebContents } from 'electron'
import { ElectronChromeExtensions } from 'electron-chrome-extensions'
import type { BrowserAction, ImportOptions, ImportSourceId, LittleAction, OverlayAction } from '../shared/ipc'
import { DEFAULT_PROFILE_ID } from '../shared/model'
import { App } from './App'
import { loadArcExtensions } from './arcExtensions'
import type { Browser } from './Browser'
import { CHROME_USER_AGENT } from './chromeIdentity'
import { attachDevProbe } from './devProbe'
import { runScenarios } from './devScenario'
import { registerExtensionClipboard } from './extensionClipboard'
import { permissionDecisions } from './permissions'
import { partitionOf } from './profiles'
import { applyPendingReset } from './reset'

app.setName('Browsy')
app.userAgentFallback = CHROME_USER_AGENT
// Dev : profil séparé. L'app installée chiffre ses cookies (fuse posé à l'empaquetage, voir electronFuses dans
// package.json) ; l'Electron de développement ne sait pas les lire et abîmerait les connexions en partageant son profil.
if (process.env.BROWSY_USER_DATA) app.setPath('userData', process.env.BROWSY_USER_DATA)
else if (!app.isPackaged) app.setPath('userData', join(app.getPath('appData'), 'Browsy-dev'))
// Dev : captures automatisées même quand la fenêtre est cachée derrière d'autres fenêtres.
if (process.env.BROWSY_CAPTURE) {
  app.commandLine.appendSwitch('disable-backgrounding-occluded-windows')
  app.commandLine.appendSwitch('disable-renderer-backgrounding')
}

// FedCM (« Se connecter avec Google » géré par le navigateur) : Electron expose l'API
// mais pas le sélecteur de compte, donc navigator.credentials.get() échoue
// (« FedCM get() rejects with NetworkError »). Sans FedCM, Google Identity Services
// bascule sur la popup classique, comme dans Brave.
app.commandLine.appendSwitch('disable-features', 'FedCm')

// Une seule instance : un lien ouvert depuis une autre app arrive dans l'instance existante.
if (!app.requestSingleInstanceLock()) app.quit()
// Réinitialisation demandée avant la relance : après le verrou (une seule instance efface), avant toute lecture.
else applyPendingReset()

let browsy: App | null = null
/** Liens et fichiers reçus avant que l'application soit prête (lancement via un lien). */
const pendingUrls: string[] = []

function openExternal(url: string): void {
  if (browsy) void browsy.openExternalUrl(url)
  else pendingUrls.push(url)
}

app.on('open-url', (event, url) => {
  event.preventDefault()
  openExternal(url)
})

// Fichier ouvert depuis le Finder (double-clic, « Ouvrir avec », dépôt sur l'icône du Dock).
app.on('open-file', (event, path) => {
  event.preventDefault()
  openExternal(pathToFileURL(path).href)
})

// ⌃Tab parcourt les onglets tant que ⌃ reste enfoncé : son relâchement, où qu'il ait lieu
// (page, interface, overlay), clôt le parcours.
app.on('web-contents-created', (_event, wc) => {
  wc.on('before-input-event', (_e, input) => {
    if (input.type === 'keyUp' && input.key === 'Control') for (const browser of browsy?.windows ?? []) browser.endTabCycle()
  })
})

/** Fenêtre à qui s'adresse un message de l'UI. */
function windowOf(sender: WebContents): Browser | undefined {
  return browsy?.windowFor(sender)
}

function registerIpc(): void {
  ipcMain.handle('ui:dispatch', async (e, action: BrowserAction | OverlayAction | LittleAction) => {
    if (!browsy) return
    const little = [...browsy.littles].find((l) => l.owns(e.sender))
    if (little) return little.dispatch(action as LittleAction)
    if (browsy.isAuxiliaryWindow(e.sender)) return browsy.dispatchFromSettings(action as BrowserAction)
    return windowOf(e.sender)?.dispatch(action, e.sender)
  })
  ipcMain.handle('ui:get-state', (e) => {
    if (!browsy) return null
    if (browsy.isAuxiliaryWindow(e.sender)) return browsy.mainWindow().uiState()
    return windowOf(e.sender)?.uiState() ?? null
  })
  ipcMain.handle('ui:get-overlay', (e) => windowOf(e.sender)?.overlayState() ?? { kind: 'hidden' })
  ipcMain.handle('ui:get-little', (e) => [...(browsy?.littles ?? [])].find((l) => l.owns(e.sender))?.state() ?? null)
  ipcMain.handle('ui:suggest', (e, query: string) => windowOf(e.sender)?.suggest(query) ?? [])
  ipcMain.handle('ui:history', (e, query: string) => (windowOf(e.sender) ?? browsy?.mainWindow())?.searchHistory(query) ?? [])
  ipcMain.handle('ui:commands', () => browsy?.commands() ?? [])
  ipcMain.handle('ui:screen-time', (_e, weekStart: string) => browsy?.screenTime.week(weekStart))
  ipcMain.handle('ui:permission-decisions', () => permissionDecisions())
  ipcMain.handle('ui:import-sources', () => browsy?.importSources() ?? [])
  ipcMain.handle('ui:import-preview', (_e, source: ImportSourceId) => browsy?.importPreview(source))
  ipcMain.handle('ui:import-run', (_e, source: ImportSourceId, options: ImportOptions) => browsy?.runImport(source, options))
  ipcMain.handle('ui:reset', () => browsy?.confirmReset() ?? false)
  ipcMain.handle('ui:onboarding-close', (_e, decline: boolean) => browsy?.closeOnboarding(decline))
}

app.whenReady().then(async () => {
  // Icônes d'extensions (crx://) affichées dans l'UI, qui vit dans la session par défaut.
  ElectronChromeExtensions.handleCRXProtocol(session.defaultSession)
  registerIpc()
  registerExtensionClipboard()

  browsy = new App()
  const browser = await browsy.start()

  if (process.env.BROWSY_ARC_EXTENSIONS === '1') await loadArcExtensions(session.fromPartition(partitionOf(DEFAULT_PROFILE_ID)))
  if (process.env.BROWSY_LOAD_EXTENSION) {
    await session.fromPartition(partitionOf(DEFAULT_PROFILE_ID)).extensions.loadExtension(process.env.BROWSY_LOAD_EXTENSION, { allowFileAccess: true })
  }
  const startUrl = process.env.BROWSY_START_URL
  if (startUrl) {
    const id = await browser.newTab(startUrl)
    const view = browser.viewOf(id)
    if (view) attachDevProbe(browser.win, view)
  }
  if (process.env.BROWSY_SCENARIO && process.env.BROWSY_CAPTURE) {
    void runScenarios(browsy, browser, process.env.BROWSY_SCENARIO.split(','), process.env.BROWSY_CAPTURE)
  }
  for (const url of pendingUrls.splice(0)) await browsy.openExternalUrl(url)
})

app.on('second-instance', (_event, argv) => {
  const url = argv.find((arg) => /^https?:\/\//.test(arg))
  if (url) void browsy?.openExternalUrl(url)
  else browsy?.mainWindow().win.show()
})

app.on('activate', () => {
  if (browsy && !browsy.windowCount) void browsy.newWindow().restore()
})
app.on('window-all-closed', () => {
  // macOS : l'application reste ouverte sans fenêtre, comme les autres navigateurs.
})
app.on('before-quit', () => browsy?.flush())
