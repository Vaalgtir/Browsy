import { hostOf } from './search'

/**
 * Temps d'écran par site : règles et calculs, sans Electron (testables).
 * Le temps est « actif » (saisie récente, ou vidéo regardée) ou « inactif » (page affichée, personne au clavier).
 * Seul le temps actif entame une limite.
 */

const MINUTE_MS = 60_000
/** Sans saisie depuis ce délai (et sans vidéo), la page est affichée mais plus utilisée. */
export const IDLE_AFTER_S = 120
/** Rallonge proposée quand la limite est atteinte. */
export const EXTENSION_MS = 15 * MINUTE_MS
export const DEFAULT_RETENTION_DAYS = 365
export const MAX_LIMIT_MINUTES = 24 * 60

/** Durées de conservation proposées, en jours (0 : sans limite). */
export const RETENTION_OPTIONS: [number, string][] = [
  [30, '1 mois'],
  [90, '3 mois'],
  [180, '6 mois'],
  [365, '1 an'],
  [730, '2 ans'],
  [0, 'Sans limite'],
]

/** Limites proposées dans le menu du site, en minutes par jour. */
export const LIMIT_PRESETS = [15, 30, 45, 60, 90, 120, 180]

export type UsageKind = 'active' | 'idle'

export interface UsageRow {
  day: string
  hour: number
  host: string
  activeMs: number
  idleMs: number
}

export interface SiteLimit {
  host: string
  minutes: number
}

/** Limite atteinte : ce qu'affiche l'écran de blocage. */
export interface SiteBlock {
  /** Domaine qui porte la limite (la page peut être sur un de ses sous-domaines). */
  host: string
  usedMs: number
  limitMs: number
}

/** Temps du jour d'un site, pour le menu des contrôles. Avec une limite, il porte sur tout le domaine limité. */
export interface SiteUsage {
  usedMs: number
  limit: { host: string; minutes: number; /** Limite et rallonges du jour. */ allowedMs: number } | null
}

/** Données d'une semaine (et de la précédente, pour comparer), pour les réglages. */
export interface ScreenTimeWeek {
  today: string
  /** Lundi de la semaine demandée. */
  start: string
  /** Premier jour enregistré. */
  firstDay: string | null
  rows: UsageRow[]
  favicons: Record<string, string>
  limits: (SiteLimit & { usedMs: number; allowedMs: number })[]
  retentionDays: number
}

// ── Sites et limites ────────────────────────────────────────────────────────

/** Site compté pour cette adresse, ou chaîne vide (page interne, fichier local…). */
export function trackedHost(url: string): string {
  return /^https?:/i.test(url) ? hostOf(url).toLowerCase() : ''
}

/** Domaine saisi à la main : « https://www.YouTube.com/feed » → « youtube.com ». Vide si ce n'est pas un domaine. */
export function parseDomain(input: string): string {
  const text = input.trim()
  if (!text || /\s/.test(text)) return ''
  const host = trackedHost(/^[a-z]+:\/\//i.test(text) ? text : `https://${text}`)
  return host.includes('.') || host === 'localhost' ? host : ''
}

/** Une limite sur « youtube.com » couvre aussi « music.youtube.com ». */
export function covers(limitHost: string, host: string): boolean {
  return host === limitHost || host.endsWith(`.${limitHost}`)
}

export function usedBy(limitHost: string, used: ReadonlyMap<string, number>): number {
  let total = 0
  for (const [host, ms] of used) if (covers(limitHost, host)) total += ms
  return total
}

interface TodayState {
  /** Minutes par jour, par domaine. */
  limits: ReadonlyMap<string, number>
  /** Temps actif du jour, par site. */
  used: ReadonlyMap<string, number>
  /** Rallonges du jour, par domaine limité. */
  extras: ReadonlyMap<string, number>
}

/** Limites qui s'appliquent à un site, de la plus précise à la plus large. */
function limitsOf(host: string, { limits, used, extras }: TodayState) {
  return [...limits]
    .filter(([limitHost]) => covers(limitHost, host))
    .sort(([a], [b]) => b.length - a.length)
    .map(([limitHost, minutes]) => ({
      host: limitHost,
      minutes,
      usedMs: usedBy(limitHost, used),
      allowedMs: minutes * MINUTE_MS + (extras.get(limitHost) ?? 0),
    }))
}

export function blockOf(host: string, state: TodayState): SiteBlock | null {
  if (!host) return null
  const reached = limitsOf(host, state).find((l) => l.usedMs >= l.allowedMs)
  return reached ? { host: reached.host, usedMs: reached.usedMs, limitMs: reached.minutes * MINUTE_MS } : null
}

export function usageOf(host: string, state: TodayState): SiteUsage {
  const [limit] = limitsOf(host, state)
  if (!limit) return { usedMs: state.used.get(host) ?? 0, limit: null }
  return { usedMs: limit.usedMs, limit: { host: limit.host, minutes: limit.minutes, allowedMs: limit.allowedMs } }
}

/** Rallonge totale du jour pour qu'il reste 15 vraies minutes, même si la limite est déjà largement dépassée. */
export function extensionFor(usedMs: number, minutes: number): number {
  return Math.max(0, usedMs - minutes * MINUTE_MS) + EXTENSION_MS
}

/** Comment compter une page affichée, au moment du relevé. */
export function classify(page: { focused: boolean; video: boolean; idleSeconds: number }): UsageKind | null {
  if (page.video) return 'active'
  if (!page.focused) return null
  return page.idleSeconds < IDLE_AFTER_S ? 'active' : 'idle'
}

// ── Jours (clé locale « 2026-12-28 ») ───────────────────────────────────────

const pad = (n: number) => String(n).padStart(2, '0')

export function dayKey(time: number | Date): string {
  const d = new Date(time)
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

/** Midi : à l'abri des changements d'heure. */
export function dayDate(day: string): Date {
  const [y, m, d] = day.split('-').map(Number)
  return new Date(y, m - 1, d, 12)
}

export function addDays(day: string, count: number): string {
  const date = dayDate(day)
  date.setDate(date.getDate() + count)
  return dayKey(date)
}

/** Lundi de la semaine de ce jour. */
export function weekStart(day: string): string {
  return addDays(day, -((dayDate(day).getDay() + 6) % 7))
}

export const weekDays = (start: string): string[] => Array.from({ length: 7 }, (_, i) => addDays(start, i))

// ── Bilans ──────────────────────────────────────────────────────────────────

export interface SiteTotal {
  host: string
  activeMs: number
  idleMs: number
}

/** Sites du plus utilisé au moins utilisé (temps actif, puis inactif). */
export function rankSites(rows: UsageRow[]): SiteTotal[] {
  const totals = new Map<string, SiteTotal>()
  for (const row of rows) {
    const total = totals.get(row.host) ?? { host: row.host, activeMs: 0, idleMs: 0 }
    total.activeMs += row.activeMs
    total.idleMs += row.idleMs
    totals.set(row.host, total)
  }
  return [...totals.values()].sort((a, b) => b.activeMs - a.activeMs || b.idleMs - a.idleMs || a.host.localeCompare(b.host))
}

export const activeTotal = (rows: UsageRow[]): number => rows.reduce((sum, row) => sum + row.activeMs, 0)

/** Moyenne par jour, sur les jours écoulés de la semaine depuis le premier relevé. */
export function dailyAverage(rows: UsageRow[], start: string, today: string, firstDay: string | null): number {
  const days = weekDays(start)
  const counted = days.filter((day) => day <= today && (!firstDay || day >= firstDay))
  return counted.length ? activeTotal(rows.filter((row) => days.includes(row.day))) / counted.length : 0
}

/** Écart relatif avec la période précédente (0,12 : 12 % de plus), ou null sans point de comparaison. */
export function changeFrom(current: number, previous: number): number | null {
  return previous > 0 ? current / previous - 1 : null
}

/** « < 1 min », « 32 min », « 1 h 05 ». Arrondi à la minute inférieure : on n'annonce pas du temps non écoulé. */
export function formatDuration(ms: number): string {
  const minutes = Math.floor(ms / MINUTE_MS)
  if (minutes < 1) return ms > 0 ? '< 1 min' : '0 min'
  if (minutes < 60) return `${minutes} min`
  const rest = minutes % 60
  return `${Math.floor(minutes / 60)} h${rest ? ` ${pad(rest)}` : ''}`
}
