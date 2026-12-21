import { useState, type CSSProperties } from 'react'
import { NOISE } from './theme'
import { browsy } from './useBrowser'

/**
 * Réinitialisation : efface toutes les données de Browsy et relance l'application,
 * comme au premier lancement. La confirmation finale est un dialogue natif (côté main).
 */

const ERASED: { label: string; hint: string }[] = [
  { label: 'Spaces et onglets', hint: 'Épinglés, dossiers, Split Views, favoris, archive' },
  { label: 'Historique', hint: 'Pages visitées et liste des téléchargements' },
  { label: 'Connexions aux sites', hint: 'Cookies, stockage local, caches, autorisations' },
  { label: 'Extensions', hint: 'Installées dans tous les profils, avec leurs réglages' },
  { label: 'Profils et réglages', hint: 'Raccourcis, Air Traffic Control, Developer Mode' },
]

export function ResetSection() {
  const [pending, setPending] = useState(false)
  const reset = async () => {
    setPending(true)
    // Si la réinitialisation est confirmée, Browsy redémarre : on ne revient pas ici.
    if (!(await browsy().reset())) setPending(false)
  }
  return (
    <>
      <h1>Réinitialiser</h1>
      <div className="import-stage reset-stage" style={{ '--noise': NOISE } as CSSProperties}>
        <div className="import-step">
          <h2 className="import-title">Repartir de zéro</h2>
          <p className="import-subtitle">Browsy redémarre comme au premier lancement. Tout ceci est effacé :</p>
          <ul className="import-list reset-list">
            {ERASED.map(({ label, hint }) => (
              <li key={label} className="import-option reset-item">
                <span className="import-option-text">
                  <span className="import-option-label">{label}</span>
                  <small>{hint}</small>
                </span>
              </li>
            ))}
          </ul>
          <p className="import-footnote">Les fichiers téléchargés restent dans ton dossier. Les données d’Arc ne sont pas touchées : tu pourras les réimporter.</p>
          <div className="import-actions">
            <button className="import-primary reset-danger" disabled={pending} onClick={reset}>
              Réinitialiser Browsy…
            </button>
          </div>
        </div>
      </div>
    </>
  )
}
