import { existsSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { app } from 'electron'

/**
 * Réinitialisation complète : Browsy repart comme au premier lancement.
 *
 * Chromium garde ouverts ses fichiers (cookies, caches, extensions, historique) tant que
 * l'application tourne : on ne peut pas les effacer à chaud. On pose donc un marqueur,
 * on relance, et le nouveau processus vide le dossier de données avant de s'en servir.
 */

const MARKER = '.browsy-reset'

/**
 * Fichiers à laisser en place : les verrous d'instance unique (pris juste avant l'effacement)
 * et Crashpad, ouvert par le gestionnaire de plantages dès le démarrage.
 */
const KEEP = new Set(['SingletonLock', 'SingletonSocket', 'SingletonCookie', 'Crashpad'])

/** Programme l'effacement et relance Browsy (sans sauvegarder l'état courant). */
export function resetAndRelaunch(): void {
  writeFileSync(join(app.getPath('userData'), MARKER), String(Date.now()))
  app.relaunch()
  // app.exit, pas app.quit : pas de before-quit, donc pas de sauvegarde de l'état qu'on efface.
  app.exit(0)
}

/** Au démarrage, avant toute lecture du dossier de données : effacement demandé au lancement précédent. */
export function applyPendingReset(): void {
  const dir = app.getPath('userData')
  if (!existsSync(join(dir, MARKER))) return
  for (const entry of readdirSync(dir)) {
    if (KEEP.has(entry) || entry === MARKER) continue
    try {
      rmSync(join(dir, entry), { recursive: true, force: true })
    } catch (error) {
      console.error(`[reset] impossible d'effacer ${entry}`, error)
    }
  }
  // En dernier : si l'effacement est interrompu, il reprendra au lancement suivant.
  rmSync(join(dir, MARKER), { force: true })
}
