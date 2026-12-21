import { join } from 'node:path'
import { app, type BrowserWindow } from 'electron'

interface NativeRestoration {
  adopt(handle: Buffer, identifier: string): boolean
  discardPending(): void
  flush(): void
}

const MODULE = 'window_restoration.node'

/**
 * Module natif (native/window-restoration, `npm run build:native`). Absent ou hors macOS :
 * pas de restauration native, la fenêtre s'ouvre comme avant.
 */
function load(): NativeRestoration | null {
  if (process.platform !== 'darwin') return null
  const file = app.isPackaged ? join(process.resourcesPath, MODULE) : join(app.getAppPath(), 'native/window-restoration/build/Release', MODULE)
  try {
    const module = { exports: {} as NativeRestoration }
    process.dlopen(module, file)
    return module.exports
  } catch (error) {
    console.warn('[restauration] module natif indisponible (npm run build:native) :', error)
    return null
  }
}

// Chargé dès l'import : macOS demande les fenêtres à restaurer avant app.whenReady().
const native = load()

/**
 * Restauration native macOS, comme Arc : la fenêtre est rendue dans son espace de bureau, plein
 * écran compris, à sa place parmi les bureaux. À appeler juste après la création de la fenêtre.
 * Renvoie true si macOS vient de restaurer la fenêtre.
 */
export function adoptRestorableWindow(win: BrowserWindow, identifier: string): boolean {
  return native?.adopt(win.getNativeWindowHandle(), identifier) ?? false
}

/** Renonce aux fenêtres que macOS proposait de restaurer et qui n'ont pas été recréées. */
export function discardPendingRestorations(): void {
  native?.discardPending()
}

/** Écrit tout de suite l'état des fenêtres (en quittant) : macOS l'écrit sinon avec retard. */
export function flushRestorableState(): void {
  native?.flush()
}
