import type { OverlayState } from './ipc'

export type FocusTarget = 'page' | 'peek' | 'overlay'

/**
 * Où remettre le clavier quand la fenêtre redevient active.
 * `overlayFocused` : l'overlay avait le focus en dernier (la barre de recherche cohabite avec la page).
 */
export function focusTargetOf(overlay: OverlayState['kind'], overlayFocused: boolean): FocusTarget {
  if (overlay === 'hidden') return 'page'
  if (overlay === 'peek') return 'peek'
  if (overlay === 'find') return overlayFocused ? 'overlay' : 'page'
  return 'overlay'
}
