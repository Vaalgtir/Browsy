import { useEffect } from 'react'
import { ImportSection } from './ImportSection'
import { browsy, useUiState } from './useBrowser'

/** Fenêtre d'accueil du premier lancement : l'import des réglages, plein cadre. */
export function Onboarding() {
  const state = useUiState()
  useEffect(() => {
    document.title = 'Bienvenue dans Browsy'
  }, [])
  if (!state) return null
  return (
    <div className="onboarding">
      <div className="onboarding-drag" />
      <ImportSection state={state} onboarding={{ close: () => void browsy().closeOnboarding(false), decline: () => void browsy().closeOnboarding(true) }} />
    </div>
  )
}
