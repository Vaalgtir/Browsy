import { useEffect, useRef } from 'react'
import { updatePopupKind } from '../../shared/chromium'
import type { UpdateState } from '../../shared/ipc'
import { IconCheck, IconClose, IconDownload, IconWarning } from './icons'
import { browsy, useUiState } from './useBrowser'

const dispatch = (action: Parameters<ReturnType<typeof browsy>['dispatch']>[0]) => void browsy().dispatch(action)

/**
 * Pop-up en bas à gauche de la page : une nouvelle version est disponible (Fermer / Télécharger et mettre à jour),
 * son téléchargement, ou les nouveautés au premier lancement après une mise à jour.
 */
export function UpdatePopup() {
  const state = useUiState()
  const ref = useRef<HTMLDivElement>(null)

  // La vue épouse la hauteur du contenu (plus de zone transparente qui bloquerait les clics sur la page).
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const observer = new ResizeObserver(() => dispatch({ type: 'update.fit', height: el.offsetHeight + 24 }))
    observer.observe(el)
    return () => observer.disconnect()
  }, [state !== null])

  if (!state) return null
  const update = state.update
  const chromium = updatePopupKind(update) === 'chromium'
  return (
    <div className="update-stage">
      <div ref={ref} className="update-popup" role="dialog" aria-live="polite" aria-label={chromium ? 'Mise à jour de Chromium' : 'Mise à jour de Browsy'}>
        <button className="update-close" aria-label="Fermer" title="Fermer" onClick={() => dispatch({ type: 'update.dismiss' })} disabled={update.status === 'installing'}>
          <IconClose />
        </button>
        {chromium ? <Chromium update={update} /> : update.status === 'updated' ? <Updated update={update} /> : <Available update={update} />}
      </div>
    </div>
  )
}

function Available({ update }: { update: UpdateState }) {
  const latest = update.latest
  if (!latest) return null
  const breaking = latest.notes.flatMap((n) => n.sections.filter((s) => /cassant|breaking/i.test(s.title)).flatMap((s) => s.items))
  const highlights = latest.notes.flatMap((n) => n.sections.filter((s) => !/cassant|breaking/i.test(s.title)).flatMap((s) => s.items))
  const busy = update.status === 'downloading' || update.status === 'installing'
  return (
    <>
      <div className="update-head">
        <span className="update-icon">
          <IconDownload />
        </span>
        <div className="update-title">
          <strong>Browsy {latest.version} est disponible</strong>
          <small>Version installée : {update.current}</small>
        </div>
      </div>

      {breaking.length > 0 && (
        <div className="update-breaking">
          <IconWarning />
          <div>
            <strong>Changements cassants</strong>
            <ul>
              {breaking.slice(0, 2).map((item) => (
                <li key={item}>{plain(item)}</li>
              ))}
            </ul>
          </div>
        </div>
      )}
      {breaking.length === 0 && highlights.length > 0 && <p className="update-summary">{plain(highlights[0])}</p>}

      {!busy && (
        <button className="update-link" onClick={() => dispatch({ type: 'update.notes' })}>
          Voir les nouveautés
        </button>
      )}

      {update.error && <p className="update-error">{update.error}</p>}

      {busy ? (
        <div className="update-progress">
          <div className="update-bar">
            <span style={{ transform: `scaleX(${update.status === 'installing' ? 1 : update.progress})` }} />
          </div>
          <small>{update.status === 'installing' ? 'Installation… Browsy va redémarrer.' : `Téléchargement… ${Math.round(update.progress * 100)} %`}</small>
        </div>
      ) : (
        <div className="update-actions">
          <span className="grow" />
          <button className="update-button" onClick={() => dispatch({ type: 'update.dismiss' })}>
            Fermer
          </button>
          {update.cannotInstall ? (
            <button className="update-button primary" title={update.cannotInstall} onClick={() => dispatch({ type: 'tab.new', url: latest.pageUrl })}>
              Télécharger
            </button>
          ) : (
            <button className="update-button primary" onClick={() => dispatch({ type: 'update.install' })}>
              {update.error ? 'Réessayer' : 'Télécharger et mettre à jour'}
            </button>
          )}
        </div>
      )}
      {update.cannotInstall && !busy && <p className="update-hint">{update.cannotInstall}</p>}
    </>
  )
}

function Updated({ update }: { update: UpdateState }) {
  const latest = update.latest
  if (!latest) return null
  const breaking = latest.notes.some((n) => n.breaking)
  const count = latest.notes.reduce((sum, n) => sum + n.sections.reduce((s, x) => s + x.items.length, 0), 0)
  return (
    <>
      <div className="update-head">
        <span className="update-icon done">
          <IconCheck />
        </span>
        <div className="update-title">
          <strong>Browsy est passé en {latest.version}</strong>
          <small>{count > 0 ? `${count} changement${count > 1 ? 's' : ''} depuis ta dernière version` : 'Mise à jour installée'}</small>
        </div>
      </div>
      {breaking && (
        <div className="update-breaking">
          <IconWarning />
          <div>
            <strong>Cette version contient des changements cassants.</strong>
          </div>
        </div>
      )}
      <div className="update-actions">
        <span className="grow" />
        <button className="update-button" onClick={() => dispatch({ type: 'update.dismiss' })}>
          Fermer
        </button>
        <button
          className="update-button primary"
          onClick={() => {
            dispatch({ type: 'update.notes' })
            dispatch({ type: 'update.dismiss' })
          }}
        >
          Voir les nouveautés
        </button>
      </div>
    </>
  )
}

/** Chromium embarqué en retard sur la dernière release stable d'Electron : correctifs de sécurité à intégrer. */
function Chromium({ update }: { update: UpdateState }) {
  const { current, electron, upgrade } = update.chromium
  if (!upgrade) return null
  return (
    <>
      <div className="update-head">
        <span className="update-icon warning">
          <IconWarning />
        </span>
        <div className="update-title">
          <strong>Chromium {upgrade.chrome} est disponible</strong>
          <small>
            Browsy embarque Chromium {current} (Electron {electron})
          </small>
        </div>
      </div>
      <p className="update-summary">
        Correctifs de sécurité livrés par Electron {upgrade.electron}, à intégrer dans Browsy.
      </p>
      <div className="update-actions">
        <span className="grow" />
        <button className="update-button" onClick={() => dispatch({ type: 'update.dismiss' })}>
          Fermer
        </button>
        <button className="update-button primary" onClick={() => dispatch({ type: 'tab.new', url: upgrade.pageUrl })}>
          Voir la release Electron
        </button>
      </div>
    </>
  )
}

/** Texte brut d'une ligne du changelog (sans Markdown), pour la pop-up. */
function plain(text: string): string {
  return text.replace(/\[([^\]]+)\]\([^)]+\)/g, '$1').replace(/\*\*([^*]+)\*\*/g, '$1').replace(/`([^`]+)`/g, '$1')
}
