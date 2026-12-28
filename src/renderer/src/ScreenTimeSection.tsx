import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import type { BrowserAction } from '../../shared/ipc'
import {
  RETENTION_OPTIONS,
  activeTotal,
  addDays,
  changeFrom,
  dailyAverage,
  dayDate,
  dayKey,
  formatDuration,
  parseDomain,
  rankSites,
  weekDays,
  weekStart,
  type ScreenTimeWeek,
  type UsageRow,
} from '../../shared/screenTime'
import { IconBack, IconClose, IconForward, IconHourglass, IconPlus } from './icons'
import { Favicon } from './Sidebar'
import { browsy } from './useBrowser'

const REFRESH_MS = 10_000
/** Sites qui ont leur couleur dans le graphique ; les autres sont regroupés en gris. */
const COLORED_SITES = 3
const LISTED_SITES = 8
const HOUR_MS = 3_600_000

type Mode = 'week' | 'day'

const formatDay = (day: string, options: Intl.DateTimeFormatOptions) => dayDate(day).toLocaleDateString('fr-FR', options)
const capitalize = (text: string) => text.charAt(0).toUpperCase() + text.slice(1)

function dayTitle(day: string, today: string): string {
  if (day === today) return 'Aujourd’hui'
  if (day === addDays(today, -1)) return 'Hier'
  return capitalize(formatDay(day, { weekday: 'long', day: 'numeric', month: 'long' }))
}

function weekTitle(start: string, today: string): string {
  if (start === weekStart(today)) return 'Cette semaine'
  if (start === addDays(weekStart(today), -7)) return 'La semaine dernière'
  return `${formatDay(start, { day: 'numeric', month: 'short' })} – ${formatDay(addDays(start, 6), { day: 'numeric', month: 'short', year: 'numeric' })}`
}

/** Réglages › Temps d'écran : bilan par semaine ou par jour, sites les plus utilisés, limites. */
export function ScreenTimeSection() {
  const [mode, setMode] = useState<Mode>('week')
  const [day, setDay] = useState(() => dayKey(Date.now()))
  const [data, setData] = useState<ScreenTimeWeek | null>(null)
  /** Site choisi dans la liste pour recevoir une limite (nouvel objet à chaque clic). */
  const [picked, setPicked] = useState<{ host: string } | null>(null)
  const start = weekStart(day)

  const wanted = useRef(start)
  wanted.current = start
  const refresh = useCallback(async () => {
    const asked = wanted.current
    const week = await browsy().screenTime(asked)
    // Réponse d'une semaine qu'on a quittée entre-temps : ignorée.
    if (asked === wanted.current) setData(week)
  }, [])
  useEffect(() => {
    void refresh()
    const timer = setInterval(() => void refresh(), REFRESH_MS)
    return () => clearInterval(timer)
  }, [start, refresh])

  const act = async (action: BrowserAction) => {
    await browsy().dispatch(action)
    await refresh()
  }

  if (!data) return <h1>Temps d’écran</h1>
  // Pendant un changement de semaine, on garde l'affichage précédent, cohérent, jusqu'à l'arrivée des données.
  const shownStart = data.start
  const shownDay = weekStart(day) === shownStart ? day : shownStart
  const days = weekDays(shownStart)
  const weekRows = data.rows.filter((row) => days.includes(row.day))
  const rows = mode === 'week' ? weekRows : weekRows.filter((row) => row.day === shownDay)
  const colored = rankSites(weekRows)
    .filter((site) => site.activeMs > 0)
    .slice(0, COLORED_SITES)
    .map((site) => site.host)

  const step = mode === 'week' ? 7 : 1
  const first = data.firstDay ?? data.today
  const canGoBack = mode === 'week' ? shownStart > weekStart(first) : shownDay > first
  const canGoForward = mode === 'week' ? addDays(shownStart, 7) <= data.today : shownDay < data.today
  const move = (count: number) => {
    const next = addDays(shownDay, count)
    setDay(next > data.today ? data.today : next < first ? first : next)
  }

  return (
    <>
      <h1>Temps d’écran</h1>
      <div className="st-toolbar">
        <div className="segmented settings-segmented">
          {(
            [
              ['week', 'Semaine'],
              ['day', 'Jour'],
            ] as const
          ).map(([id, label]) => (
            <button key={id} className={mode === id ? 'segment active' : 'segment'} aria-pressed={mode === id} onClick={() => setMode(id)}>
              {label}
            </button>
          ))}
        </div>
        <div className="st-period">
          <button className="settings-icon-button" aria-label="Période précédente" disabled={!canGoBack} onClick={() => move(-step)}>
            <IconBack />
          </button>
          <span>{mode === 'week' ? weekTitle(shownStart, data.today) : dayTitle(shownDay, data.today)}</span>
          <button className="settings-icon-button" aria-label="Période suivante" disabled={!canGoForward} onClick={() => move(step)}>
            <IconForward />
          </button>
        </div>
      </div>

      <section className="st-card">
        {mode === 'week' ? <WeekSummary data={data} rows={weekRows} /> : <Figure label="Temps d’écran" value={activeTotal(rows)} detail={idleDetail(rows)} />}
        <UsageChart
          columns={mode === 'week' ? weekColumns(days, weekRows, data.today) : hourColumns(rows)}
          sites={colored}
          average={mode === 'week' ? dailyAverage(data.rows, shownStart, data.today, data.firstDay) : null}
          onOpen={
            mode === 'week'
              ? (key) => {
                  setDay(key)
                  setMode('day')
                }
              : undefined
          }
        />
      </section>

      <TopSites
        key={`${mode}-${mode === 'week' ? shownStart : shownDay}`}
        data={data}
        rows={rows}
        sites={colored}
        onLimit={(host) => setPicked({ host })}
      />
      <Limits data={data} picked={picked} act={act} />

      <h2>Données</h2>
      <div className="settings-row">
        <div className="settings-label">
          <span>Conserver les relevés</span>
          <small>Ils restent sur ce Mac. La navigation privée n’est pas suivie.</small>
        </div>
        <div className="settings-control">
          <select value={data.retentionDays} onChange={(e) => void act({ type: 'screenTime.setRetention', days: Number(e.target.value) })} aria-label="Durée de conservation">
            {RETENTION_OPTIONS.map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </div>
      </div>
      <div className="settings-row">
        <div className="settings-label">
          <span>Effacer les relevés</span>
          <small>Les limites restent en place.</small>
        </div>
        <div className="settings-control">
          <button className="settings-button" disabled={!data.firstDay} onClick={() => void act({ type: 'screenTime.clear' })}>
            Effacer…
          </button>
        </div>
      </div>
    </>
  )
}

// ── En-tête ──────────────────────────────────────────────────────────────

function Figure({ label, value, detail }: { label: string; value: number; detail?: ReactNode }) {
  return (
    <header className="st-figure">
      <span className="st-figure-label">{label}</span>
      <span className="st-figure-value">{formatDuration(value)}</span>
      {detail && <span className="st-figure-detail">{detail}</span>}
    </header>
  )
}

function idleDetail(rows: UsageRow[]): string | undefined {
  const idle = rows.reduce((sum, row) => sum + row.idleMs, 0)
  return idle >= 60_000 ? `et ${formatDuration(idle)} inactif` : undefined
}

function WeekSummary({ data, rows }: { data: ScreenTimeWeek; rows: UsageRow[] }) {
  const average = dailyAverage(rows, data.start, data.today, data.firstDay)
  const change = changeFrom(average, dailyAverage(data.rows, addDays(data.start, -7), data.today, data.firstDay))
  const percent = change === null ? null : Math.round(change * 100)
  const detail =
    percent === null
      ? `${formatDuration(activeTotal(rows))} au total`
      : percent === 0
        ? 'Comme la semaine précédente'
        : `${percent > 0 ? '↑' : '↓'} ${Math.abs(percent)} % par rapport à la semaine précédente`
  return <Figure label="Moyenne par jour" value={average} detail={detail} />
}

// ── Graphique ────────────────────────────────────────────────────────────

interface Column {
  key: string
  /** Libellé sous la barre (vide : pas de libellé). */
  tick: string
  title: string
  rows: UsageRow[]
  disabled?: boolean
}

function weekColumns(days: string[], rows: UsageRow[], today: string): Column[] {
  return days.map((day) => ({
    key: day,
    tick: capitalize(formatDay(day, { weekday: 'short' }).replace('.', '')),
    title: dayTitle(day, today),
    rows: rows.filter((row) => row.day === day),
    disabled: day > today,
  }))
}

function hourColumns(rows: UsageRow[]): Column[] {
  return Array.from({ length: 24 }, (_, hour) => ({
    key: String(hour),
    tick: hour % 6 === 0 ? `${hour} h` : '',
    title: `De ${hour} h à ${hour + 1} h`,
    rows: rows.filter((row) => row.hour === hour),
  }))
}

/** Haut de l'axe : une durée ronde, divisible en deux graduations lisibles. */
function axisMax(ms: number, hourly: boolean): number {
  if (hourly) return HOUR_MS
  return ([1, 2, 4, 6, 8, 12, 16, 24].find((hours) => ms <= hours * HOUR_MS) ?? 24) * HOUR_MS
}

/** Barres empilées par jour ou par heure : les trois premiers sites de la semaine, puis le reste. */
function UsageChart({ columns, sites, average, onOpen }: { columns: Column[]; sites: string[]; average: number | null; onOpen?(key: string): void }) {
  const [hovered, setHovered] = useState<string | null>(null)
  const totals = columns.map((column) => activeTotal(column.rows))
  const max = axisMax(Math.max(...totals), average === null)
  const share = (ms: number) => `${Math.min(100, (ms / max) * 100)}%`
  const hasOther = columns.some((column) => column.rows.some((row) => row.activeMs > 0 && !sites.includes(row.host)))
  return (
    <figure className="st-chart">
      <div className="st-plot" data-hourly={average === null || undefined}>
        {[max, max / 2, 0].map((tick) => (
          <div key={tick} className="st-grid" style={{ bottom: share(tick) }}>
            <span>{tick === 0 ? '0' : formatDuration(tick)}</span>
          </div>
        ))}
        <div className="st-columns">
          {columns.map((column, i) => {
            const segments = [
              ...sites.map((host, index) => ({ label: host, series: String(index + 1), ms: activeTotal(column.rows.filter((row) => row.host === host)) })),
              { label: 'Autres sites', series: 'other', ms: activeTotal(column.rows.filter((row) => !sites.includes(row.host))) },
            ].filter((segment) => segment.ms > 0)
            const description = [`${column.title} : ${formatDuration(totals[i])}`, ...segments.map((s) => `${s.label} ${formatDuration(s.ms)}`)].join(', ')
            const show = () => setHovered(column.key)
            const hide = () => setHovered((current) => (current === column.key ? null : current))
            return (
              <button
                key={column.key}
                className="st-column"
                data-static={!onOpen || undefined}
                disabled={column.disabled}
                aria-label={onOpen ? `${description}. Ouvrir ce jour` : description}
                onClick={() => onOpen?.(column.key)}
                onPointerEnter={show}
                onPointerLeave={hide}
                onFocus={show}
                onBlur={hide}
              >
                <span className="st-bar" style={{ height: share(totals[i]) }}>
                  {segments.map((segment) => (
                    <span key={segment.series} data-series={segment.series} style={{ flexGrow: segment.ms }} />
                  ))}
                </span>
                {column.tick && <span className="st-tick">{column.tick}</span>}
                {hovered === column.key && (
                  <span className="st-tooltip" data-align={i < columns.length / 3 ? 'start' : i >= (columns.length * 2) / 3 ? 'end' : undefined}>
                    <span className="st-tooltip-title">{column.title}</span>
                    <strong>{formatDuration(totals[i])}</strong>
                    {[...segments].reverse().map((segment) => (
                      <span key={segment.series} className="st-tooltip-row">
                        <i data-series={segment.series} />
                        <b>{formatDuration(segment.ms)}</b>
                        <span>{segment.label}</span>
                      </span>
                    ))}
                  </span>
                )}
              </button>
            )
          })}
        </div>
        {!!average && (
          <div className="st-average" style={{ bottom: share(average) }}>
            <span>moy.</span>
          </div>
        )}
      </div>
      {sites.length > 0 && (
        <figcaption className="st-legend">
          {sites.map((host, i) => (
            <span key={host}>
              <i data-series={i + 1} />
              {host}
            </span>
          ))}
          {hasOther && (
            <span>
              <i data-series="other" />
              Autres sites
            </span>
          )}
        </figcaption>
      )}
    </figure>
  )
}

// ── Les plus utilisés ────────────────────────────────────────────────────

function TopSites({ data, rows, sites, onLimit }: { data: ScreenTimeWeek; rows: UsageRow[]; sites: string[]; onLimit(host: string): void }) {
  const [expanded, setExpanded] = useState(false)
  const ranked = rankSites(rows).filter((site) => site.activeMs + site.idleMs >= 1000)
  const max = ranked[0]?.activeMs ?? 0
  return (
    <>
      <h2>Les plus utilisés</h2>
      {ranked.length === 0 && <p className="st-empty">Aucun site sur cette période.</p>}
      <div className="st-sites">
        {(expanded ? ranked : ranked.slice(0, LISTED_SITES)).map((site) => {
          const series = sites.indexOf(site.host)
          const limited = data.limits.some((limit) => limit.host === site.host)
          return (
            <button key={site.host} className="st-site" title={limited ? `${site.host} a déjà une limite` : `Limiter ${site.host}`} disabled={limited} onClick={() => onLimit(site.host)}>
              <Favicon src={data.favicons[site.host]} url={`https://${site.host}`} size={22} />
              <span className="st-site-main">
                <span className="st-site-name">
                  {site.host}
                  {limited && <IconHourglass />}
                </span>
                <span className="st-site-measure">
                  <span className="st-site-bar" data-series={series >= 0 ? series + 1 : 'other'} style={{ width: max ? `${(site.activeMs / max) * 70}%` : 0 }} />
                  <span className="st-site-time">{formatDuration(site.activeMs)}</span>
                </span>
              </span>
              {site.idleMs >= 60_000 && <span className="st-site-idle">{formatDuration(site.idleMs)} inactif</span>}
            </button>
          )
        })}
      </div>
      {!expanded && ranked.length > LISTED_SITES && (
        <button className="settings-link st-more" onClick={() => setExpanded(true)}>
          Afficher les {ranked.length} sites
        </button>
      )}
    </>
  )
}

// ── Limites ──────────────────────────────────────────────────────────────

function Limits({ data, picked, act }: { data: ScreenTimeWeek; picked: { host: string } | null; act(action: BrowserAction): Promise<void> }) {
  const [host, setHost] = useState('')
  const [minutes, setMinutes] = useState(30)
  const [invalid, setInvalid] = useState(false)
  const form = useRef<HTMLFormElement>(null)
  // Site choisi dans la liste : on amène le formulaire, prêt à recevoir la durée.
  useEffect(() => {
    if (!picked) return
    setHost(picked.host)
    setInvalid(false)
    form.current?.scrollIntoView({ block: 'nearest' })
    form.current?.querySelector<HTMLInputElement>('.st-duration input')?.focus()
  }, [picked])
  return (
    <>
      <h2>Limites par jour</h2>
      <p className="settings-intro st-intro">Seul le temps actif compte, sous-domaines compris. Une fois la limite atteinte, le site est bloqué jusqu’à minuit, avec la possibilité d’ajouter 15 minutes.</p>
      <div className="settings-list">
        {data.limits.map((limit) => (
          <div key={limit.host} className="settings-list-row st-limit">
            <Favicon src={data.favicons[limit.host]} url={`https://${limit.host}`} size={20} />
            <span className="grow st-limit-main">
              <span>{limit.host}</span>
              <span className="st-meter" data-reached={limit.usedMs >= limit.allowedMs || undefined}>
                <span style={{ width: `${Math.min(100, (limit.usedMs / limit.allowedMs) * 100)}%` }} />
              </span>
              <small>
                {formatDuration(limit.usedMs)} sur {formatDuration(limit.allowedMs)} aujourd’hui
                {limit.usedMs >= limit.allowedMs && ' · limite atteinte'}
              </small>
            </span>
            <Duration key={limit.minutes} minutes={limit.minutes} onCommit={(value) => void act({ type: 'screenTime.setLimit', host: limit.host, minutes: value })} />
            <button className="settings-icon-button" title="Retirer la limite" aria-label={`Retirer la limite de ${limit.host}`} onClick={() => void act({ type: 'screenTime.setLimit', host: limit.host, minutes: null })}>
              <IconClose />
            </button>
          </div>
        ))}
      </div>
      <form
        ref={form}
        className="settings-add"
        onSubmit={(e) => {
          e.preventDefault()
          const domain = parseDomain(host)
          setInvalid(!domain)
          if (!domain) return
          void act({ type: 'screenTime.setLimit', host: domain, minutes })
          setHost('')
        }}
      >
        <input
          className="settings-input grow"
          value={host}
          placeholder="exemple.com"
          aria-label="Domaine à limiter"
          aria-invalid={invalid}
          spellCheck={false}
          onChange={(e) => {
            setInvalid(false)
            setHost(e.target.value)
          }}
        />
        <Duration minutes={minutes} onCommit={setMinutes} />
        <button className="settings-button" type="submit">
          <IconPlus /> Limiter
        </button>
      </form>
      {invalid && (
        <p className="st-error" role="alert">
          Indique un domaine, par exemple « exemple.com ».
        </p>
      )}
    </>
  )
}

/** Saisie d'une durée en heures et minutes, validée en quittant le champ ou avec Entrée. */
function Duration({ minutes, onCommit }: { minutes: number; onCommit(minutes: number): void }) {
  const [hours, setHours] = useState(String(Math.floor(minutes / 60)))
  const [rest, setRest] = useState(String(minutes % 60))
  const commit = () => {
    const total = Math.min(24 * 60, Math.max(1, Math.floor(Number(hours) || 0) * 60 + Math.floor(Number(rest) || 0)))
    setHours(String(Math.floor(total / 60)))
    setRest(String(total % 60))
    if (total !== minutes) onCommit(total)
  }
  const field = (value: string, set: (value: string) => void, max: number, label: string) => (
    <input
      className="settings-input"
      type="number"
      min={0}
      max={max}
      value={value}
      aria-label={label}
      onChange={(e) => set(e.target.value)}
      onFocus={(e) => e.target.select()}
      onKeyDown={(e) => e.key === 'Enter' && commit()}
    />
  )
  return (
    <span className="st-duration" onBlur={(e) => !e.currentTarget.contains(e.relatedTarget) && commit()}>
      {field(hours, setHours, 24, 'Heures')} h {field(rest, setRest, 59, 'Minutes')} min
    </span>
  )
}
