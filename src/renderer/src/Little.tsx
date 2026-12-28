import { useEffect, useState } from 'react'
import type { LittleState } from '../../shared/ipc'
import { IconBack, IconChevron, IconForward, IconReload } from './icons'
import { LimitScreen } from './LimitScreen'
import { Favicon } from './Sidebar'
import { SpaceIcon } from './SpaceIcon'
import { applyTheme } from './theme'
import { browsy, displayHost } from './useBrowser'

/** Mini-fenêtre, aux couleurs du Space proposé : navigation, adresse, « Ouvrir dans… » (⌘O) et choix du Space. */
export function Little() {
  const [state, setState] = useState<LittleState | null>(null)
  useEffect(() => {
    // Une page rapide (fichier local) peut être chargée avant cette barre : on demande l'état, sans attendre un changement.
    void browsy()
      .getLittle()
      .then((initial) => setState((current) => current ?? initial))
    return browsy().onLittle(setState)
  }, [])
  const theme = state?.space.theme
  useEffect(() => {
    if (!theme) return
    const apply = () => applyTheme(theme)
    apply()
    const media = window.matchMedia('(prefers-color-scheme: dark)')
    media.addEventListener('change', apply)
    return () => media.removeEventListener('change', apply)
  }, [theme])
  const dispatch = browsy().dispatch
  return (
    <>
      <header className="little-bar">
        <div className="little-nav">
          <button className="icon-button" disabled={!state?.canGoBack} onClick={() => dispatch({ type: 'little.back' })} aria-label="Précédent">
            <IconBack />
          </button>
          <button className="icon-button" disabled={!state?.canGoForward} onClick={() => dispatch({ type: 'little.forward' })} aria-label="Suivant">
            <IconForward />
          </button>
          <button className="icon-button" onClick={() => dispatch({ type: 'little.reload' })} aria-label="Recharger" title="Recharger (⌘R)">
            <IconReload />
          </button>
        </div>
        <button className="little-url" onClick={() => dispatch({ type: 'little.copy' })} title={state ? `${state.title || state.url}\nCopier le lien (⌘⇧C)` : undefined}>
          {state && <Favicon src={state.favicon} url={state.url} />}
          <span className="little-host">{state ? displayHost(state.url) : 'Chargement…'}</span>
        </button>
        {state && (
          <div className="little-open">
            <button onClick={() => dispatch({ type: 'little.expand' })} title={`Ouvrir dans ${state.space.name} (⌘O)`}>
              <SpaceIcon icon={state.space.icon} name={state.space.name} size={15} />
              <span className="little-space">Ouvrir dans {state.space.name}</span>
              <kbd>⌘O</kbd>
            </button>
            {state.canChooseSpace && (
              <button
                className="little-choose"
                aria-label="Choisir un autre Space"
                title="Choisir un autre Space"
                onClick={(e) => {
                  const box = e.currentTarget.parentElement!.getBoundingClientRect()
                  void dispatch({ type: 'little.spaces', x: box.left, y: box.bottom + 6 })
                }}
              >
                <IconChevron open={false} />
              </button>
            )}
          </div>
        )}
      </header>
      <div className="little-page">{state?.block && <LimitScreen block={state.block} style={{ inset: 0, borderRadius: 10 }} onExtend={() => dispatch({ type: 'little.extend' })} />}</div>
    </>
  )
}
