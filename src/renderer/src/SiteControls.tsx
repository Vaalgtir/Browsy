import { useLayoutEffect, useRef, type ReactNode } from 'react'
import type { ExtensionInfo, OverlayState } from '../../shared/ipc'
import type { Rect } from '../../shared/layout'
import { formatDuration, type SiteUsage } from '../../shared/screenTime'
import type { PermissionDecision } from '../../shared/sitePermissions'
import { useExtensionActions } from './extensionActions'
import { IconCode, IconHourglass, IconInspect, IconLink, IconLock, IconMore, IconPlus, IconSearch, IconWarning, PERMISSION_ICONS } from './icons'
import { applyTheme } from './theme'
import { browsy } from './useBrowser'

/** Menu « Contrôles du site » ouvert depuis la barre d'URL, à la façon d'Arc : actions, extensions, réglages du site. */
export function SiteControls({ overlay }: { overlay: Extract<OverlayState, { kind: 'site-controls' }> }) {
  const { site } = overlay
  const dispatch = browsy().dispatch
  const zoom = Math.round(site.zoom * 100)
  const ref = useFitToContent()
  // Teinte du Space, comme la sidebar (variables posées sur le popover seul).
  useLayoutEffect(() => {
    if (ref.current) applyTheme(overlay.theme, ref.current)
  }, [overlay.theme, ref])
  const isWeb = /^https?:/.test(site.url)
  return (
    <div ref={ref} className="popover site-controls fit" role="dialog" aria-label="Contrôles du site" onKeyDown={(e) => e.key === 'Escape' && dispatch({ type: 'overlay.close' })}>
      <div className="site-quick">
        <button className="site-tile" title="Copier le lien" aria-label="Copier le lien" onClick={() => dispatch({ type: 'tab.copyUrl', id: site.tabId })}>
          <IconLink />
        </button>
        <button className="site-tile" title="Copier en Markdown" aria-label="Copier en Markdown" onClick={() => dispatch({ type: 'tab.copyUrl', id: site.tabId, markdown: true })}>
          <span className="md">M↓</span>
        </button>
        <button className="site-tile" title="Outils de développement" aria-label="Outils de développement" onClick={() => dispatch({ type: 'tab.devtools', id: site.tabId })}>
          <IconInspect />
        </button>
      </div>

      {overlay.extensions.length > 0 && <Extensions extensions={overlay.extensions} partition={overlay.partition} anchor={overlay.anchor} />}

      <section className="site-section">
        <h3>Réglages</h3>
        <div className="setting-row">
          <div className="setting-main">
            <span className={zoom === 100 ? 'setting-icon' : 'setting-icon on'}>
              <IconSearch />
            </span>
            <button className="setting-text" onClick={() => dispatch({ type: 'site.zoom', tabId: site.tabId, delta: 0 })} title="Revenir à la taille réelle">
              <span className="setting-title">Zoom</span>
              <span className="setting-state">{zoom} %</span>
            </button>
          </div>
          <div className="setting-stepper">
            <button onClick={() => dispatch({ type: 'site.zoom', tabId: site.tabId, delta: -1 })} aria-label="Zoom arrière">
              −
            </button>
            <button onClick={() => dispatch({ type: 'site.zoom', tabId: site.tabId, delta: 1 })} aria-label="Zoom avant">
              +
            </button>
          </div>
        </div>
        {site.host && (
          <SettingRow
            icon={<IconCode />}
            title="Developer Mode"
            state={site.devMode ? 'Activé' : 'Désactivé'}
            on={site.devMode}
            onClick={() => dispatch({ type: 'devMode.toggle', host: site.host })}
          />
        )}
        {site.screenTime && (
          <div className="setting-row">
            <button className="setting-main" aria-haspopup="menu" title="Limiter le temps passé sur ce site" onClick={() => dispatch({ type: 'screenTime.limitMenu', tabId: site.tabId })}>
              <span className={site.screenTime.limit ? 'setting-icon on' : 'setting-icon'}>
                <IconHourglass />
              </span>
              <span className="setting-text">
                <span className="setting-title">Temps d’écran</span>
                <span className="setting-state">{usageLabel(site.screenTime)}</span>
              </span>
            </button>
          </div>
        )}
      </section>

      {site.permissions.length > 0 && (
        <section className="site-section">
          <h3>Autorisations</h3>
          {site.permissions.map(({ key, label, icon, decision }) => {
            const Icon = PERMISSION_ICONS[icon]
            return (
              <div key={key} className="setting-row">
                <button className="setting-main" aria-haspopup="menu" onClick={() => dispatch({ type: 'site.permissionMenu', tabId: site.tabId, key })}>
                  <span className={decision === 'allow' ? 'setting-icon on' : 'setting-icon'}>
                    <Icon />
                  </span>
                  <span className="setting-text">
                    <span className="setting-title">{label}</span>
                    <span className="setting-state">{decision ? DECISION_STATES[decision] : 'Demander'}</span>
                  </span>
                </button>
              </div>
            )
          })}
        </section>
      )}

      <footer className="site-footer">
        {isWeb ? (
          <span className={site.secure ? 'site-security secure' : 'site-security'}>
            {site.secure ? <IconLock /> : <IconWarning />}
            {site.secure ? 'Sécurisé' : 'Non sécurisé'}
          </span>
        ) : (
          <span />
        )}
        <button className="site-more" aria-label="Plus d’options" title="Plus d’options" onClick={() => dispatch({ type: 'site.moreMenu', tabId: site.tabId })}>
          <IconMore />
        </button>
      </footer>
    </div>
  )
}

const DECISION_STATES: Record<PermissionDecision, string> = { allow: 'Autorisé', withhold: 'Autorisé, non transmis', deny: 'Bloqué' }

const usageLabel = ({ usedMs, limit }: SiteUsage) => (limit ? `${formatDuration(usedMs)} sur ${formatDuration(limit.allowedMs)}` : `${formatDuration(usedMs)} aujourd’hui`)

/** Ligne de réglage façon Arc : pastille ronde (pleine si actif), titre, état ; un clic bascule. */
function SettingRow({ icon, title, state, on, onClick }: { icon: ReactNode; title: string; state: string; on: boolean; onClick(): void }) {
  return (
    <div className="setting-row">
      <button className="setting-main" role="switch" aria-checked={on} onClick={onClick}>
        <span className={on ? 'setting-icon on' : 'setting-icon'}>{icon}</span>
        <span className="setting-text">
          <span className="setting-title">{title}</span>
          <span className="setting-state">{state}</span>
        </span>
      </button>
    </div>
  )
}

/** Marges du popover dans sa vue, en haut et en bas (place de l'ombre) : voir `.popover`. */
const POPOVER_INSET_Y = 10 + 28

/** Signale la hauteur du contenu au process principal, qui ajuste la vue : ni vide en bas, ni défilement inutile. */
export function useFitToContent() {
  const ref = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    let last = 0
    const report = () => {
      const height = el.scrollHeight + POPOVER_INSET_Y
      if (height === last) return
      last = height
      void browsy().dispatch({ type: 'overlay.fit', height })
    }
    report()
    // Le popover suit son contenu ; ses sections aussi, au cas où il serait bridé par la hauteur de la vue.
    const observer = new ResizeObserver(report)
    observer.observe(el)
    for (const child of el.children) observer.observe(child)
    return () => observer.disconnect()
  }, [])
  return ref
}

/**
 * Extensions du profil, en tuiles d'icônes (nom en infobulle, badge comme dans Chrome).
 * Leur popup s'ouvre sous le bouton des contrôles du site, une fois ce menu refermé.
 */
function Extensions({ extensions, partition, anchor }: { extensions: ExtensionInfo[]; partition: string; anchor: Rect }) {
  const dispatch = browsy().dispatch
  const { actionOf, activate } = useExtensionActions(partition)
  return (
    <section className="site-section">
      <h3>Extensions</h3>
      <div className="extension-grid">
        {extensions.map((ext) => {
          const action = actionOf(ext.id)
          const label = action.title && action.title !== ext.name ? `${ext.name} — ${action.title}` : ext.name
          return (
            <button
              key={ext.id}
              className="extension-tile"
              title={label}
              aria-label={label}
              onClick={() => {
                void activate(ext.id, anchor)
                void dispatch({ type: 'overlay.close' })
              }}
            >
              <img src={action.iconUrl} width={20} height={20} alt="" draggable={false} />
              {action.badge && (
                <span className="extension-badge" style={{ background: action.badge.color }}>
                  {action.badge.text}
                </span>
              )}
            </button>
          )
        })}
        <button
          className="extension-tile add"
          title="Ajouter depuis le Chrome Web Store"
          aria-label="Ajouter une extension depuis le Chrome Web Store"
          onClick={() => dispatch({ type: 'tab.new', url: 'https://chromewebstore.google.com/' })}
        >
          <IconPlus />
        </button>
      </div>
    </section>
  )
}
