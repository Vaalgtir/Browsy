import { useCallback, useEffect, useState } from 'react'
import type { BrowserAction } from '../../shared/ipc'
import { decidedOrigins, originLabel, parseSiteOrigin, permissionChoices, sitePermissions, type PermissionDecision, type PermissionDecisions } from '../../shared/sitePermissions'
import { IconChevron, IconPlus, PERMISSION_ICONS } from './icons'
import { browsy } from './useBrowser'

/** Réglages › Sites : autorisations mémorisées de chaque site. */
export function SitesSection() {
  const [decisions, setDecisions] = useState<PermissionDecisions | null>(null)
  const [query, setQuery] = useState('')
  const [open, setOpen] = useState<string | null>(null)
  /** Site ajouté à la main : affiché avant même sa première décision. */
  const [added, setAdded] = useState<string | null>(null)
  const [address, setAddress] = useState('')
  const [invalid, setInvalid] = useState(false)

  const refresh = useCallback(async () => setDecisions(await browsy().permissionDecisions()), [])
  useEffect(() => {
    void refresh()
    // Une autorisation a pu changer dans une page entre-temps.
    const onFocus = () => void refresh()
    window.addEventListener('focus', onFocus)
    return () => window.removeEventListener('focus', onFocus)
  }, [refresh])
  const act = async (action: BrowserAction) => {
    await browsy().dispatch(action)
    await refresh()
  }

  if (!decisions) return null
  const decided = decidedOrigins(decisions)
  const all = added && !decided.includes(added) ? [added, ...decided] : decided
  const origins = all.filter((origin) => origin.includes(query.trim().toLowerCase()))

  return (
    <>
      <h1>Sites</h1>
      <p className="settings-intro">Ce que chaque site a le droit d’utiliser. Ces choix valent pour tous les profils ; recharge une page déjà ouverte pour les appliquer.</p>
      <form
        className="settings-add"
        onSubmit={(e) => {
          e.preventDefault()
          const origin = parseSiteOrigin(address)
          setInvalid(!origin)
          if (!origin) return
          setAdded(origin)
          setOpen(origin)
          setQuery('')
          setAddress('')
        }}
      >
        <input
          className="settings-input grow"
          value={address}
          placeholder="exemple.com"
          aria-label="Site à régler"
          aria-invalid={invalid}
          spellCheck={false}
          onChange={(e) => {
            setInvalid(false)
            setAddress(e.target.value)
          }}
        />
        <button className="settings-button" type="submit">
          <IconPlus /> Ajouter
        </button>
      </form>
      {invalid && (
        <p className="st-error" role="alert">
          Indique l’adresse d’un site, par exemple « exemple.com ».
        </p>
      )}

      <h2>Sites réglés</h2>
      {all.length > 0 && <input className="settings-input search" value={query} placeholder="Rechercher un site" aria-label="Rechercher un site" spellCheck={false} onChange={(e) => setQuery(e.target.value)} />}
      {origins.map((origin) => (
        <SiteGroup
          key={origin}
          origin={origin}
          decisions={decisions}
          open={open === origin}
          onToggle={() => setOpen(open === origin ? null : origin)}
          onDecide={(key, decision) => {
            // Le site reste affiché même si sa dernière décision vient d'être retirée.
            setAdded(origin)
            void act({ type: 'site.permission', key, decision })
          }}
          onForget={() => {
            setAdded(null)
            setOpen(null)
            void act({ type: 'site.forgetPermissions', origin })
          }}
        />
      ))}
      {!origins.length && <p className="st-empty">{all.length ? 'Aucun site ne correspond.' : 'Aucun site réglé pour l’instant.'}</p>}
    </>
  )
}

function SiteGroup({ origin, decisions, open, onToggle, onDecide, onForget }: {
  origin: string
  decisions: PermissionDecisions
  open: boolean
  onToggle(): void
  onDecide(key: string, decision: PermissionDecision | null): void
  onForget(): void
}) {
  const permissions = sitePermissions(decisions, origin)
  const names = (decision: PermissionDecision) => permissions.filter((p) => p.decision === decision).map((p) => p.label).join(', ')
  const allowed = names('allow')
  const withheld = names('withhold')
  const denied = names('deny')
  const summary = [allowed && `Autorisé : ${allowed}`, withheld && `Autorisé sans transmettre : ${withheld}`, denied && `Bloqué : ${denied}`].filter(Boolean).join(' · ')
  return (
    <div className="site-group">
      <button className="site-group-head" aria-expanded={open} onClick={onToggle}>
        <IconChevron open={open} />
        <span className="site-group-name">
          <span>{originLabel(origin)}</span>
          <small>{summary || 'Demande à chaque fois'}</small>
        </span>
      </button>
      {open && (
        <div className="site-group-body">
          {permissions.map(({ key, label, icon, decision }) => {
            const Icon = PERMISSION_ICONS[icon]
            return (
              <label key={key} className="site-permission">
                <Icon />
                <span>{label}</span>
                <select value={decision ?? 'ask'} onChange={(e) => onDecide(key, e.target.value === 'ask' ? null : (e.target.value as PermissionDecision))}>
                  {permissionChoices(key).map(([choice, text]) => (
                    <option key={text} value={choice ?? 'ask'}>
                      {text}
                    </option>
                  ))}
                </select>
              </label>
            )
          })}
          <button className="settings-button" onClick={onForget}>
            Oublier ce site
          </button>
        </div>
      )}
    </div>
  )
}
