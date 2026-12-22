import iconUrl from '../../../build/icon.png'
import changelogMarkdown from '../../../CHANGELOG.md?raw'
import { parseChangelog } from '../../shared/changelog'
import type { UiState } from '../../shared/ipc'
import { ChangelogVersion, InlineMarkdown } from './Changelog'
import { browsy } from './useBrowser'

const REPO_URL = 'https://github.com/Vaalgtir/Browsy'
const SITE_URL = 'https://browsy.doug-apes.fr'
const CHANGELOG = parseChangelog(changelogMarkdown).filter((e) => e.version !== 'Non publié' && e.sections.length)

const dispatch: typeof window.browsy.dispatch = (action) => browsy().dispatch(action)

/** Réglages › À propos : version, mises à jour, historique des versions. */
export function AboutSection({ state }: { state: UiState }) {
  const update = state.update
  const { settings } = state.persisted
  const busy = update.status === 'checking' || update.status === 'downloading' || update.status === 'installing'
  return (
    <>
      <h1>À propos</h1>
      <div className="about-card">
        <img className="about-icon" src={iconUrl} alt="" />
        <div className="about-text">
          <strong>Browsy {update.current}</strong>
          <small>
            Navigateur open source, licence MIT ·{' '}
            <a href={REPO_URL} onClick={(e) => (e.preventDefault(), void dispatch({ type: 'tab.new', url: REPO_URL }))}>
              code source
            </a>{' '}
            ·{' '}
            <a href={SITE_URL} onClick={(e) => (e.preventDefault(), void dispatch({ type: 'tab.new', url: SITE_URL }))}>
              site
            </a>
          </small>
          {update.installPath && <small className="mono about-path" title={update.installPath}>
              {update.installPath}
            </small>}
        </div>
      </div>

      <section className="settings-group">
        <h2>Mises à jour</h2>
        <div className="settings-row">
          <div className="settings-label">
            <span>{statusLabel(state)}</span>
            {update.error && <small className="about-error">{update.error}</small>}
            {update.cannotInstall && <small>{update.cannotInstall}</small>}
          </div>
          <div className="settings-control">
            {update.status === 'available' && !update.cannotInstall ? (
              <button className="settings-button primary" onClick={() => void dispatch({ type: 'update.install' })}>
                Télécharger et mettre à jour
              </button>
            ) : (
              <button className="settings-button" disabled={busy} onClick={() => void dispatch({ type: 'update.check' })}>
                {update.status === 'checking' ? 'Recherche…' : 'Rechercher les mises à jour'}
              </button>
            )}
          </div>
        </div>
        <ChromiumRow state={state} />
        <div className="settings-row">
          <div className="settings-label">
            <span>Vérifier automatiquement</span>
            <small>Browsy et Chromium, au lancement puis toutes les 6 heures. Une pop-up en bas à gauche signale la nouvelle version.</small>
          </div>
          <div className="settings-control">
            <button
              role="switch"
              aria-checked={settings.autoUpdateCheck}
              className={settings.autoUpdateCheck ? 'switch on' : 'switch'}
              onClick={() => void dispatch({ type: 'settings.update', patch: { autoUpdateCheck: !settings.autoUpdateCheck } })}
            >
              <span className="switch-knob" />
            </button>
          </div>
        </div>
      </section>

      {update.status === 'available' && update.latest && update.latest.notes.length > 0 && (
        <section className="settings-group">
          <h2>Dans la prochaine version</h2>
          <div className="changelog">
            {update.latest.notes.map((entry) => (
              <ChangelogVersion key={entry.version} entry={entry} />
            ))}
          </div>
        </section>
      )}

      <section className="settings-group">
        <h2>Historique des versions</h2>
        <p className="settings-intro">
          <InlineMarkdown text="Les **changements cassants** demandent une action ou modifient un comportement existant : ils sont toujours en tête de leur version." />
        </p>
        <div className="changelog">
          {CHANGELOG.map((entry) => (
            <ChangelogVersion key={entry.version} entry={entry} latest={entry.version === update.current} />
          ))}
        </div>
      </section>
    </>
  )
}

/** Chromium embarqué, face à la dernière release stable d'Electron. */
function ChromiumRow({ state }: { state: UiState }) {
  const { current, electron, upgrade, chromeStable, checking, checkedAt, error } = state.update.chromium
  const time = checkedAt && new Date(checkedAt).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })
  return (
    <div className="settings-row">
      <div className="settings-label">
        <span>
          Chromium {current} · Electron {electron}
        </span>
        {upgrade ? (
          <small className="about-warning">
            Electron {upgrade.electron} (publié le {new Date(upgrade.date).toLocaleDateString('fr-FR')}) embarque Chromium {upgrade.chrome} : correctifs de sécurité à intégrer dans
            Browsy.
          </small>
        ) : checking ? (
          <small>Vérification de Chromium…</small>
        ) : checkedAt && !error ? (
          <small>À jour : aucune release stable d'Electron n'embarque de Chromium plus récent (vérifié à {time}).</small>
        ) : (
          !error && <small>Pas encore vérifié depuis le lancement.</small>
        )}
        {error && <small className="about-error">{error}</small>}
        {chromeStable && <small>Chrome stable pour macOS : {chromeStable}.</small>}
      </div>
      {upgrade && (
        <div className="settings-control">
          <button className="settings-button" onClick={() => void dispatch({ type: 'tab.new', url: upgrade.pageUrl })}>
            Voir la release Electron
          </button>
        </div>
      )}
    </div>
  )
}

function statusLabel({ update }: UiState): string {
  switch (update.status) {
    case 'checking':
      return 'Recherche de mises à jour…'
    case 'available':
      return `Browsy ${update.latest?.version} est disponible.`
    case 'downloading':
      return `Téléchargement de ${update.latest?.version}… ${Math.round(update.progress * 100)} %`
    case 'installing':
      return 'Installation… Browsy va redémarrer.'
    case 'up-to-date':
      return `Browsy est à jour${update.checkedAt ? ` (vérifié à ${new Date(update.checkedAt).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })})` : ''}.`
    default:
      return 'Aucune vérification depuis le lancement.'
  }
}
