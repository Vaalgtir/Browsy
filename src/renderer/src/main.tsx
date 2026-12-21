import { StrictMode, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import { DownloadFlightView, StatusView, ToastView } from './Bubbles'
import { Little } from './Little'
import { Onboarding } from './Onboarding'
import { Overlay } from './Overlay'
import { Settings } from './Settings'
import { Sidebar } from './Sidebar'
import { UpdatePopup } from './UpdatePopup'
import './styles.css'

/**
 * La même page sert toutes les vues de l'interface, choisie par `?view=` :
 * sidebar (fenêtre, avec la carte de contenu), sidebar flottante, overlay
 * (Command bar, recherche, contrôles du site), notification, URL survolée, vol d'un téléchargement,
 * réglages, mini-fenêtre, onboarding, pop-up de mise à jour.
 */
const params = new URLSearchParams(location.search)
const view = params.get('view') ?? 'sidebar'
const floating = params.get('floating') === '1'
document.documentElement.dataset.view = floating ? 'floating' : view

const views: Record<string, ReactNode> = {
  sidebar: <Sidebar floating={floating} />,
  overlay: <Overlay />,
  toast: <ToastView />,
  status: <StatusView />,
  fly: <DownloadFlightView />,
  settings: <Settings />,
  little: <Little />,
  onboarding: <Onboarding />,
  update: <UpdatePopup />,
}

createRoot(document.getElementById('root')!).render(<StrictMode>{views[view] ?? null}</StrictMode>)
