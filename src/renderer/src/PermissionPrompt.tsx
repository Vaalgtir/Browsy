import { useEffect, useLayoutEffect, useState } from 'react'
import type { OverlayState, PermissionDecision } from '../../shared/ipc'
import { IconBell, IconCamera, IconLocation, IconMic, IconShield } from './icons'
import { useFitToContent } from './SiteControls'
import { applyTheme } from './theme'
import { browsy } from './useBrowser'

const ICONS = { camera: IconCamera, mic: IconMic, location: IconLocation, notifications: IconBell, shield: IconShield }

/** Demande d'autorisation d'un site, ancrée sous la barre d'adresse, aux couleurs du Space (comme les contrôles du site). */
export function PermissionPrompt({ overlay }: { overlay: Extract<OverlayState, { kind: 'permission' }> }) {
  const ref = useFitToContent()
  const [remember, setRemember] = useState(true)
  useLayoutEffect(() => {
    if (ref.current) applyTheme(overlay.theme, ref.current)
  }, [overlay.theme, ref])
  // Focus sur le pop-up, pas sur « Autoriser » : une touche tapée dans la page ne doit rien accorder.
  useEffect(() => ref.current?.focus({ preventScroll: true }), [ref])

  const answer = (decision: PermissionDecision) => browsy().dispatch({ type: 'permission.answer', requestId: overlay.requestId, decision, remember })
  const Icon = ICONS[overlay.icon]
  return (
    <div
      ref={ref}
      className="popover site-controls permission-prompt fit"
      role="alertdialog"
      tabIndex={-1}
      aria-labelledby="permission-title"
      onKeyDown={(e) => e.key === 'Escape' && browsy().dispatch({ type: 'overlay.close' })}
    >
      <div className="permission-head">
        <span className="setting-icon on">
          <Icon />
        </span>
        <p id="permission-title" className="permission-text">
          <strong>{overlay.host}</strong> souhaite {overlay.label}
        </p>
      </div>
      <label className="permission-remember">
        <input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} />
        Mémoriser pour ce site
      </label>
      <div className="permission-actions">
        <button className="permission-button" onClick={() => answer('deny')}>
          Bloquer
        </button>
        <button className="permission-button primary" onClick={() => answer('allow')}>
          Autoriser
        </button>
      </div>
    </div>
  )
}
