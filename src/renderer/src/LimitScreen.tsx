import { useLayoutEffect, useRef, type CSSProperties } from 'react'
import type { SpaceTheme } from '../../shared/model'
import { formatDuration, type SiteBlock } from '../../shared/screenTime'
import { IconHourglass } from './icons'
import { applyTheme } from './theme'

/**
 * Limite de temps d'écran atteinte : prend la place de la page, masquée par le process main, aux mêmes bornes.
 * `theme` : couleurs du Space, quand la vue ne les porte pas déjà (overlay).
 */
export function LimitScreen({ block, theme, style, onExtend }: { block: SiteBlock; theme?: SpaceTheme; style?: CSSProperties; onExtend(): void }) {
  const ref = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    if (theme && ref.current) applyTheme(theme, ref.current)
  }, [theme])
  return (
    <div ref={ref} className="limit-screen" role="alert" style={style}>
      <div className="limit-content">
        <span className="limit-icon">
          <IconHourglass />
        </span>
        <h2>Vous n’avez plus de temps disponible</h2>
        <p>
          <strong>{block.host}</strong>
          <span>
            {formatDuration(block.usedMs)} aujourd’hui, pour une limite de {formatDuration(block.limitMs)}
          </span>
        </p>
        <button className="limit-extend" onClick={onExtend}>
          Ajouter 15 minutes
        </button>
      </div>
    </div>
  )
}
