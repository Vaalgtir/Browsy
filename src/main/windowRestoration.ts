import type { BrowserWindow } from 'electron'
import { loadNativeModule } from './nativeModule'

interface NativeRestoration {
  adopt(handle: Buffer, identifier: string): boolean
  discardPending(): void
  flush(): void
}

// Chargé dès l'import : macOS demande les fenêtres à restaurer avant app.whenReady().
// Module absent : pas de restauration native, la fenêtre s'ouvre comme avant.
const native = loadNativeModule<NativeRestoration>('window-restoration', 'window_restoration.node')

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
