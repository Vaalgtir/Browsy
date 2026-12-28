import { join } from 'node:path'
import { app } from 'electron'

/**
 * Charge un module natif macOS (native/<dossier>, `npm run build:native`).
 * Absent ou hors macOS : null, la fonction concernée est simplement désactivée.
 */
export function loadNativeModule<T>(folder: string, file: string): T | null {
  if (process.platform !== 'darwin') return null
  const path = app.isPackaged ? join(process.resourcesPath, file) : join(app.getAppPath(), 'native', folder, 'build/Release', file)
  try {
    const module = { exports: {} as T }
    process.dlopen(module, path)
    return module.exports
  } catch (error) {
    console.warn(`[natif] module ${file} indisponible (npm run build:native) :`, error)
    return null
  }
}
