import { useEffect, useRef, useState } from 'react'
import type { DownloadFlight, Toast } from '../../shared/ipc'
import { IconCheck, IconDownload } from './icons'
import { browsy } from './useBrowser'

/** Notification ponctuelle (« Lien copié »), en bas de la page. */
export function ToastView() {
  const [toast, setToast] = useState<Toast | null>(null)
  const [last, setLast] = useState<Toast | null>(null)
  useEffect(
    () =>
      browsy().onToast((t) => {
        setToast(t)
        if (t) setLast(t)
      }),
    [],
  )
  if (!last) return null
  if (last.qr)
    return (
      <div className="toast-stage toast-stage-qr">
        <div
          key={last.id}
          className={toast ? 'toast toast-qr' : 'toast toast-qr leaving'}
          role="status"
          title="Cliquer pour fermer"
          onClick={() => void browsy().dispatch({ type: 'toast.dismiss' })}
        >
          {/* SVG produit par la bibliothèque qrcode à partir de l'URL : pas de contenu de la page. */}
          <div className="toast-qr-code" dangerouslySetInnerHTML={{ __html: last.qr }} />
          <span className="toast-text">
            <span className="toast-message">{last.message}</span>
            {last.detail && <span className="toast-detail">{last.detail}</span>}
          </span>
        </div>
      </div>
    )
  return (
    <div className="toast-stage">
      {/* Clé = identifiant : chaque nouvelle notification rejoue l'entrée. */}
      <div key={last.id} className={toast ? 'toast' : 'toast leaving'} role="status">
        <span className="toast-icon">
          <IconCheck />
        </span>
        <span className="toast-text">
          <span className="toast-message">{last.message}</span>
          {last.detail && <span className="toast-detail">{last.detail}</span>}
        </span>
      </div>
    </div>
  )
}

/** URL du lien survolé dans la page, en bas à gauche (comme Chrome et Arc). Sans animation : très fréquent. */
export function StatusView() {
  const [url, setUrl] = useState('')
  useEffect(() => browsy().onStatus(setUrl), [])
  if (!url) return null
  return (
    <div className="status-stage">
      <span className="status-bubble">{url}</span>
    </div>
  )
}

const FLIGHT_MS = 650
const FLIGHT_STEPS = 16
const ICON_HALF = 14

/**
 * Téléchargement lancé : l'icône surgit au point du clic, puis file en arc jusqu'au bouton Library
 * en rapetissant. Trajectoire en courbe de Bézier quadratique, échantillonnée en images clés
 * (transform et opacité seulement). Mouvement réduit : pas de vol, le bouton Library rebondit seul.
 */
export function DownloadFlightView() {
  const icon = useRef<HTMLDivElement>(null)
  useEffect(
    () =>
      browsy().onFly(({ from, to }) => {
        const el = icon.current
        if (!el || matchMedia('(prefers-reduced-motion: reduce)').matches) return
        // Point de contrôle : au-dessus du milieu, pour une trajectoire en cloche.
        const control = { x: (from.x + to.x) / 2, y: Math.min(from.y, to.y) - Math.min(90, Math.abs(to.x - from.x) * 0.35 + 30) }
        const frames: Keyframe[] = []
        for (let i = 0; i <= FLIGHT_STEPS; i++) {
          const t = i / FLIGHT_STEPS
          const x = (1 - t) ** 2 * from.x + 2 * (1 - t) * t * control.x + t ** 2 * to.x
          const y = (1 - t) ** 2 * from.y + 2 * (1 - t) * t * control.y + t ** 2 * to.y
          const scale = 1 - 0.55 * t
          frames.push({ transform: `translate(${x - ICON_HALF}px, ${y - ICON_HALF}px) scale(${scale})`, opacity: t > 0.85 ? 1 - (t - 0.85) / 0.15 : 1, offset: t })
        }
        el.getAnimations().forEach((a) => a.cancel())
        // Apparition au point de départ (pop), puis vol, accéléré vers la cible.
        el.animate(
          [
            { transform: `translate(${from.x - ICON_HALF}px, ${from.y - ICON_HALF}px) scale(0.4)`, opacity: 0 },
            { transform: `translate(${from.x - ICON_HALF}px, ${from.y - ICON_HALF}px) scale(1.1)`, opacity: 1 },
            { transform: `translate(${from.x - ICON_HALF}px, ${from.y - ICON_HALF}px) scale(1)`, opacity: 1 },
          ],
          { duration: 160, easing: 'cubic-bezier(0.23, 1, 0.32, 1)' },
        ).onfinish = () => {
          el.animate(frames, { duration: FLIGHT_MS, easing: 'cubic-bezier(0.55, 0, 0.75, 0.3)', fill: 'forwards' })
        }
      }),
    [],
  )
  return (
    <div className="download-flight" ref={icon} aria-hidden>
      <IconDownload />
    </div>
  )
}
