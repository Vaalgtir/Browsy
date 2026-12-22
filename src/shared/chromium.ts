import type { UpdateState } from './ipc'

/** Entrée de https://releases.electronjs.org/releases.json (champs utilisés). */
export interface ElectronRelease {
  version: string
  chrome: string
  date: string
}

/** Compare deux versions numériques pointées (« 156.0.8078.159 ») : négatif si a < b. */
export function compareDotted(a: string, b: string): number {
  const pa = a.split('.').map(Number)
  const pb = b.split('.').map(Number)
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const diff = (pa[i] || 0) - (pb[i] || 0)
    if (diff) return diff
  }
  return 0
}

/**
 * Release stable d'Electron qui embarque le Chromium le plus récent, s'il est plus récent que `currentChrome`.
 * Les préversions (nightly, alpha, beta) sont ignorées ; à Chromium égal, la version d'Electron la plus haute l'emporte.
 */
export function electronUpgrade(releases: ElectronRelease[], currentChrome: string): ElectronRelease | null {
  let best: ElectronRelease | null = null
  for (const release of releases) {
    if (release.version.includes('-') || !/^\d+(\.\d+)+$/.test(release.chrome ?? '')) continue
    if (compareDotted(release.chrome, currentChrome) <= 0) continue
    if (!best || compareDotted(release.chrome, best.chrome) > 0 || (compareDotted(release.chrome, best.chrome) === 0 && compareDotted(release.version, best.version) > 0)) {
      best = release
    }
  }
  return best
}

/** Pop-up en bas à gauche : la mise à jour de Browsy passe en priorité, sinon l'alerte Chromium. */
export function updatePopupKind(update: UpdateState): 'browsy' | 'chromium' | null {
  const { status, dismissed, chromium } = update
  if (!dismissed && (status === 'available' || status === 'downloading' || status === 'installing' || status === 'updated')) return 'browsy'
  if (chromium.upgrade && !chromium.dismissed) return 'chromium'
  return null
}
