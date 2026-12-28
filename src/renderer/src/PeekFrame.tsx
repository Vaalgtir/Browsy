import { useEffect } from 'react'
import type { OverlayState } from '../../shared/ipc'
import { peekBounds } from '../../shared/layout'
import { IconClose, IconExpand } from './icons'
import { LimitScreen } from './LimitScreen'
import { browsy, displayHost, useUiState } from './useBrowser'

/**
 * Cadre de Peek (Arc) : la page s'ouvre par-dessus l'onglet épinglé, sans le quitter.
 * La page elle-même est une vue web posée au-dessus de cet overlay, aux bornes de `peekBounds`.
 * Derrière, une capture floutée des pages affichées : on voit qu'on n'a pas quitté l'onglet,
 * sans que son contenu ne se confonde avec celui de Peek.
 */
export function PeekFrame({ peek }: { peek: Extract<OverlayState, { kind: 'peek' }> }) {
  const state = useUiState()
  const dispatch = browsy().dispatch
  const blocked = !!state?.peekBlock
  // Page masquée par une limite de temps d'écran : c'est ce cadre qui reçoit Échap.
  useEffect(() => {
    if (!blocked) return
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && void browsy().dispatch({ type: 'peek.close' })
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [blocked])
  if (!state) return null
  const { peekBlock } = state
  const { page, radius } = state.layout
  const panel = peekBounds(state.layout.card)
  const host = displayHost(peek.url)
  return (
    <div className="peek-scrim" onMouseDown={(e) => e.target === e.currentTarget && dispatch({ type: 'peek.close' })}>
      {peek.backdrop?.length ? (
        <div className="peek-backdrop" style={{ left: page.x, top: page.y, width: page.width, height: page.height, borderRadius: radius }}>
          {peek.backdrop.map((shot, i) => (
            <img
              key={i}
              src={shot.src}
              alt=""
              style={{ left: shot.rect.x - page.x, top: shot.rect.y - page.y, width: shot.rect.width, height: shot.rect.height }}
            />
          ))}
        </div>
      ) : null}
      <div className="peek-shadow" style={{ left: panel.x, top: panel.y, width: panel.width, height: panel.height }} />
      {peekBlock && (
        <LimitScreen
          block={peekBlock}
          theme={state.persisted.spaces.find((space) => space.id === state.spaceId)?.theme}
          style={{ left: panel.x, top: panel.y, width: panel.width, height: panel.height, borderRadius: 12 }}
          onExtend={() => dispatch({ type: 'screenTime.extend', host: peekBlock.host })}
        />
      )}
      <div className="peek-actions" style={{ left: panel.x + panel.width + 12, top: panel.y + 4 }}>
        <button className="peek-button" onClick={() => dispatch({ type: 'peek.close' })} aria-label="Fermer" title="Fermer (Échap)">
          <IconClose />
        </button>
        <button className="peek-button" onClick={() => dispatch({ type: 'peek.expand' })} aria-label="Ouvrir en onglet" title={`Ouvrir ${host || 'la page'} dans un onglet`}>
          <IconExpand />
        </button>
      </div>
    </div>
  )
}
