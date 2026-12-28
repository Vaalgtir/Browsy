import { contextBridge, ipcRenderer } from 'electron'
import { injectBrowserAction } from 'electron-chrome-extensions/browser-action'
import type { DialogRequest, DownloadFlight, LittleState, OverlayState, Toast, UiApi, UiEvent, UiState } from '../shared/ipc'

// API browserAction (icônes, badges et popups d'extensions) pour les contrôles du site, dans l'overlay.
if (location.search.includes('view=overlay')) injectBrowserAction()

function subscribe<T>(channel: string, listener: (payload: T) => void): () => void {
  const handler = (_event: Electron.IpcRendererEvent, payload: T) => listener(payload)
  ipcRenderer.on(channel, handler)
  return () => ipcRenderer.off(channel, handler)
}

const api: UiApi = {
  dispatch: (action) => ipcRenderer.invoke('ui:dispatch', action),
  getState: () => ipcRenderer.invoke('ui:get-state'),
  onState: (listener) => subscribe<UiState>('ui:state', listener),
  onEvent: (listener) => subscribe<UiEvent>('ui:event', listener),
  suggest: (query) => ipcRenderer.invoke('ui:suggest', query),
  getOverlay: () => ipcRenderer.invoke('ui:get-overlay'),
  onOverlay: (listener) => subscribe<OverlayState>('ui:overlay', listener),
  onToast: (listener) => subscribe<Toast | null>('ui:toast', listener),
  onStatus: (listener) => subscribe<string>('ui:status', listener),
  onFly: (listener) => subscribe<DownloadFlight>('ui:fly', listener),
  searchHistory: (query) => ipcRenderer.invoke('ui:history', query),
  commands: () => ipcRenderer.invoke('ui:commands'),
  screenTime: (weekStart) => ipcRenderer.invoke('ui:screen-time', weekStart),
  permissionDecisions: () => ipcRenderer.invoke('ui:permission-decisions'),
  getLittle: () => ipcRenderer.invoke('ui:get-little'),
  onLittle: (listener) => subscribe<LittleState>('ui:little', listener),
  importSources: () => ipcRenderer.invoke('ui:import-sources'),
  importPreview: (source) => ipcRenderer.invoke('ui:import-preview', source),
  runImport: (source, options) => ipcRenderer.invoke('ui:import-run', source, options),
  reset: () => ipcRenderer.invoke('ui:reset'),
  closeOnboarding: (decline) => ipcRenderer.invoke('ui:onboarding-close', decline),
  onDialog: (listener) => subscribe<DialogRequest | null>('ui:dialog', listener),
}

contextBridge.exposeInMainWorld('browsy', api)
