import { useEffect, useState, type CSSProperties } from 'react'
import type { ImportCounts, ImportOptions, ImportResult, ImportSource, ImportSourceId, UiState } from '../../shared/ipc'
import { IconCheck } from './icons'
import { NOISE } from './theme'
import { browsy } from './useBrowser'

/**
 * Import depuis un autre navigateur, en deux étapes façon onboarding d'Arc :
 * 1. le navigateur source, 2. les données à reprendre. Puis le bilan.
 */

type Step = { kind: 'source' } | { kind: 'data'; source: ImportSource } | { kind: 'done'; source: ImportSource; counts: ImportCounts }

// Espace insécable : « 4 extensions » ne se coupe pas en fin de ligne.
const plural = (n: number, one: string, many = `${one}s`) => `${n}\u00a0${n > 1 ? many : one}`

const CATEGORIES: { key: keyof ImportOptions; label: string; hint: string; count: (c: ImportCounts) => string; summary?: (c: ImportCounts) => string }[] = [
  {
    key: 'spaces',
    label: 'Spaces',
    hint: 'Thèmes, icônes, onglets épinglés, dossiers et Split Views',
    count: (c) => `${plural(c.spaces, 'Space')} · ${plural(c.pinned, 'épinglé')}`,
  },
  { key: 'favorites', label: 'Favoris', hint: 'Les sites en haut de la sidebar', count: (c) => plural(c.favorites, 'favori') },
  { key: 'extensions', label: 'Extensions', hint: "Et leur épinglage dans la barre d'outils", count: (c) => plural(c.extensions, 'extension') },
  {
    key: 'linkRules',
    label: 'Air Traffic Control',
    hint: "Où s'ouvrent les liens venus d'autres apps",
    count: (c) => plural(c.linkRules, 'règle'),
    summary: (c) => plural(c.linkRules, 'règle de liens', 'règles de liens'),
  },
  { key: 'devMode', label: 'Developer Mode', hint: 'Les sites où il est activé', count: (c) => plural(c.devMode, 'site'), summary: (c) => plural(c.devMode, 'site en Developer Mode', 'sites en Developer Mode') },
]

const totalOf = (c: ImportCounts, key: keyof ImportOptions) => (key === 'spaces' ? c.spaces : c[key])

/** Onboarding du premier lancement : la même section, seule dans sa fenêtre, qu'on peut passer. */
export interface OnboardingHandlers {
  /** « Plus tard » ou import terminé. */
  close(): void
  /** « Ne plus demander ». */
  decline(): void
}

export function ImportSection({ state, onboarding }: { state: UiState; onboarding?: OnboardingHandlers }) {
  const [step, setStep] = useState<Step>({ kind: 'source' })
  return (
    <>
      {!onboarding && <h1>Importer</h1>}
      <div className="import-stage" style={{ '--noise': NOISE } as CSSProperties}>
        <StepDots current={step.kind === 'source' ? 0 : step.kind === 'data' ? 1 : 2} />
        {step.kind === 'source' && <SourceStep onboarding={onboarding} onNext={(source) => setStep({ kind: 'data', source })} />}
        {step.kind === 'data' && (
          <DataStep
            key={step.source.id}
            source={step.source}
            alreadyImported={state.persisted.settings.arcImport === 'done'}
            onBack={() => setStep({ kind: 'source' })}
            onDone={(counts) => setStep({ kind: 'done', source: step.source, counts })}
          />
        )}
        {step.kind === 'done' && <DoneStep source={step.source} counts={step.counts} title={onboarding ? 'Tout est prêt' : 'Bienvenue dans Browsy'} onClose={() => (onboarding ? onboarding.close() : setStep({ kind: 'source' }))} />}
      </div>
    </>
  )
}

function StepDots({ current }: { current: number }) {
  return (
    <div className="import-dots" aria-label={current < 2 ? `Étape ${current + 1} sur 2` : 'Import terminé'}>
      {[0, 1].map((i) => (
        <span key={i} className={i === current ? 'import-dot active' : i < current ? 'import-dot past' : 'import-dot'} />
      ))}
    </div>
  )
}

// ── Étape 1 : navigateur source ──────────────────────────────────────────

function SourceStep({ onboarding, onNext }: { onboarding?: OnboardingHandlers; onNext(source: ImportSource): void }) {
  const [sources, setSources] = useState<ImportSource[] | null>(null)
  const [selected, setSelected] = useState<ImportSourceId | null>(null)
  useEffect(() => {
    browsy()
      .importSources()
      .then((list) => {
        setSources(list)
        // Un seul navigateur disponible : déjà choisi.
        const available = list.filter((s) => s.available)
        if (available.length === 1) setSelected(available[0].id)
      })
  }, [])
  const source = sources?.find((s) => s.id === selected)
  return (
    <div className="import-step">
      <h2 className="import-title">{onboarding ? 'Bienvenue dans Browsy' : "D'où viens-tu ?"}</h2>
      <p className="import-subtitle">
        {onboarding ? 'Reprends tes Spaces, tes onglets et tes extensions là où tu les as laissés.' : 'Choisis le navigateur dont tu veux reprendre les données.'}
      </p>
      <div className="import-sources" role="radiogroup" aria-label="Navigateur">
        {sources?.map((s) => (
          <button
            key={s.id}
            role="radio"
            aria-checked={s.id === selected}
            disabled={!s.available}
            className={s.id === selected ? 'import-source selected' : 'import-source'}
            onClick={() => setSelected(s.id)}
            onDoubleClick={() => s.available && onNext(s)}
          >
            {s.icon ? <img src={s.icon} width={56} height={56} alt="" /> : <span className="import-source-placeholder">{s.name[0]}</span>}
            <span className="import-source-name">{s.name}</span>
            <span className="import-source-status">{s.available ? 'Données trouvées' : 'Introuvable sur ce Mac'}</span>
            {s.id === selected && (
              <span className="import-source-check">
                <IconCheck />
              </span>
            )}
          </button>
        ))}
      </div>
      <div className="import-actions">
        {onboarding && (
          <button className="import-secondary" onClick={onboarding.close}>
            Plus tard
          </button>
        )}
        <button className="import-primary" disabled={!source} onClick={() => source && onNext(source)}>
          Continuer
        </button>
      </div>
      {onboarding && (
        <button className="import-skip" onClick={onboarding.decline}>
          Ne plus demander
        </button>
      )}
    </div>
  )
}

// ── Étape 2 : données à importer ─────────────────────────────────────────

function DataStep({
  source,
  alreadyImported,
  onBack,
  onDone,
}: {
  source: ImportSource
  alreadyImported: boolean
  onBack(): void
  onDone(counts: ImportCounts): void
}) {
  const [preview, setPreview] = useState<ImportResult | null>(null)
  const [options, setOptions] = useState<ImportOptions>({ spaces: true, favorites: true, extensions: true, linkRules: true, devMode: true })
  const [running, setRunning] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    browsy()
      .importPreview(source.id)
      .then((result) => {
        setPreview(result)
        // Rien à importer dans une catégorie : décochée d'office.
        if (result.ok) setOptions((o) => Object.fromEntries(CATEGORIES.map(({ key }) => [key, o[key] && totalOf(result.counts, key) > 0])) as unknown as ImportOptions)
      })
  }, [source.id])

  const counts = preview?.ok ? preview.counts : null
  const chosen = CATEGORIES.filter(({ key }) => options[key])
  const run = async () => {
    setRunning(true)
    setError(null)
    const result = await browsy().runImport(source.id, options)
    setRunning(false)
    if (result.ok) onDone(result.counts)
    else setError(result.error)
  }

  return (
    <div className="import-step">
      <h2 className="import-title">Que veux-tu importer ?</h2>
      <p className="import-subtitle">
        Depuis {source.name}. {alreadyImported ? 'Tu as déjà importé une fois : tout sera ajouté à côté de l’existant.' : `Les données d’${source.name} ne sont pas modifiées.`}
      </p>
      {preview && !preview.ok ? (
        <p className="import-error">{preview.error}</p>
      ) : (
        <div className="import-list">
          {CATEGORIES.map(({ key, label, hint, count }) => {
            const empty = !!counts && totalOf(counts, key) === 0
            return (
              <label key={key} className={empty ? 'import-option empty' : 'import-option'}>
                <input
                  type="checkbox"
                  checked={options[key]}
                  disabled={!counts || empty || running}
                  onChange={(e) => setOptions({ ...options, [key]: e.target.checked })}
                />
                <span className="import-checkbox" aria-hidden>
                  <IconCheck />
                </span>
                <span className="import-option-text">
                  <span className="import-option-label">{label}</span>
                  <small>{hint}</small>
                </span>
                <span className="import-option-count">{counts ? (empty ? 'Rien à importer' : count(counts)) : '…'}</span>
              </label>
            )
          })}
        </div>
      )}
      {error && <p className="import-error">{error}</p>}
      <p className="import-footnote">Les connexions aux sites (cookies) et les réglages des extensions ne sont pas repris.</p>
      <div className="import-actions">
        <button className="import-secondary" disabled={running} onClick={onBack}>
          Retour
        </button>
        <button className="import-primary" disabled={!counts || !chosen.length || running} onClick={run}>
          {running ? (
            <>
              <span className="import-spinner" aria-hidden /> Import en cours…
            </>
          ) : (
            'Importer'
          )}
        </button>
      </div>
    </div>
  )
}

// ── Bilan ────────────────────────────────────────────────────────────────

function DoneStep({ source, counts, title, onClose }: { source: ImportSource; counts: ImportCounts; title: string; onClose(): void }) {
  const lines = CATEGORIES.filter(({ key }) => totalOf(counts, key) > 0).map(({ count, summary }) => (summary ?? count)(counts))
  return (
    <div className="import-step done">
      <span className="import-done-badge">
        <IconCheck />
      </span>
      <h2 className="import-title">{title}</h2>
      <p className="import-subtitle">{lines.length ? `Repris depuis ${source.name} : ${lines.join(', ')}.` : `Rien de nouveau à reprendre depuis ${source.name}.`}</p>
      <div className="import-actions">
        <button className="import-primary" onClick={onClose}>
          Terminé
        </button>
      </div>
    </div>
  )
}
