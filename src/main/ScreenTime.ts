import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { app } from 'electron'
import {
  DEFAULT_RETENTION_DAYS,
  MAX_LIMIT_MINUTES,
  addDays,
  blockOf,
  dayKey,
  extensionFor,
  trackedHost,
  usageOf,
  usedBy,
  type ScreenTimeWeek,
  type SiteBlock,
  type SiteUsage,
  type UsageKind,
  type UsageRow,
} from '../shared/screenTime'

/** Une icône plus lourde (data URL) ne vaut pas la place qu'elle prendrait. */
const MAX_FAVICON_LENGTH = 20_000

/**
 * Temps d'écran par site et par heure, limites et rallonges du jour, en SQLite. Tout reste sur le Mac.
 * La journée en cours est aussi gardée en mémoire : savoir si un site est bloqué ne lit pas la base.
 */
export class ScreenTime {
  private readonly db: DatabaseSync
  private closed = false
  private day = ''
  private readonly used = new Map<string, number>()
  private readonly extras = new Map<string, number>()
  private readonly limits = new Map<string, number>()
  private readonly favicons = new Map<string, string>()

  constructor(
    file = join(app.getPath('userData'), 'screen-time.sqlite'),
    private readonly clock: () => number = Date.now,
  ) {
    this.db = new DatabaseSync(file)
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      CREATE TABLE IF NOT EXISTS usage (
        day TEXT NOT NULL,
        hour INTEGER NOT NULL,
        host TEXT NOT NULL,
        active_ms INTEGER NOT NULL DEFAULT 0,
        idle_ms INTEGER NOT NULL DEFAULT 0,
        PRIMARY KEY (day, hour, host)
      ) WITHOUT ROWID;
      CREATE TABLE IF NOT EXISTS sites (host TEXT PRIMARY KEY, favicon TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS limits (host TEXT PRIMARY KEY, minutes INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS extensions (day TEXT NOT NULL, host TEXT NOT NULL, extra_ms INTEGER NOT NULL, PRIMARY KEY (day, host));
      CREATE TABLE IF NOT EXISTS options (key TEXT PRIMARY KEY, value TEXT NOT NULL);
    `)
    for (const row of this.all<{ host: string; minutes: number }>('SELECT host, minutes FROM limits')) this.limits.set(row.host, row.minutes)
    for (const row of this.all<{ host: string; favicon: string }>('SELECT host, favicon FROM sites')) this.favicons.set(row.host, row.favicon)
    this.syncDay()
  }

  private all<T>(sql: string, ...params: (string | number)[]): T[] {
    return this.db.prepare(sql).all(...params) as unknown as T[]
  }

  /** Nouveau jour : compteurs et rallonges repartent de zéro, les relevés trop anciens sont effacés. */
  private syncDay(): void {
    const today = dayKey(this.clock())
    if (today === this.day || this.closed) return
    this.day = today
    this.purge()
    this.loadToday()
  }

  private loadToday(): void {
    this.used.clear()
    this.extras.clear()
    for (const row of this.all<{ host: string; ms: number }>('SELECT host, SUM(active_ms) AS ms FROM usage WHERE day = ? GROUP BY host', this.day)) this.used.set(row.host, row.ms)
    for (const row of this.all<{ host: string; ms: number }>('SELECT host, extra_ms AS ms FROM extensions WHERE day = ?', this.day)) this.extras.set(row.host, row.ms)
  }

  private get todayState() {
    this.syncDay()
    return { limits: this.limits, used: this.used, extras: this.extras }
  }

  // ── Relevés ─────────────────────────────────────────────────────────────

  record(host: string, kind: UsageKind, ms: number): void {
    if (!host || ms <= 0 || this.closed) return
    this.syncDay()
    const amount = Math.round(ms)
    const [active, idle] = kind === 'active' ? [amount, 0] : [0, amount]
    this.db
      .prepare(
        `INSERT INTO usage (day, hour, host, active_ms, idle_ms) VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(day, hour, host) DO UPDATE SET active_ms = active_ms + excluded.active_ms, idle_ms = idle_ms + excluded.idle_ms`,
      )
      .run(this.day, new Date(this.clock()).getHours(), host, active, idle)
    if (active) this.used.set(host, (this.used.get(host) ?? 0) + active)
  }

  setFavicon(host: string, favicon: string | undefined): void {
    if (!host || !favicon || favicon.length > MAX_FAVICON_LENGTH || this.favicons.get(host) === favicon || this.closed) return
    this.favicons.set(host, favicon)
    this.db.prepare('INSERT INTO sites (host, favicon) VALUES (?, ?) ON CONFLICT(host) DO UPDATE SET favicon = excluded.favicon').run(host, favicon)
  }

  // ── Limites ─────────────────────────────────────────────────────────────

  /** Limite atteinte pour cette adresse, ou null. */
  blockFor(url: string): SiteBlock | null {
    return this.limits.size ? blockOf(trackedHost(url), this.todayState) : null
  }

  /** Temps du jour de cette adresse, ou null si elle n'est pas suivie. */
  usageFor(url: string): SiteUsage | null {
    const host = trackedHost(url)
    return host ? usageOf(host, this.todayState) : null
  }

  /** Change ou retire (null) une limite ; les rallonges du jour, accordées sur l'ancienne, tombent. */
  setLimit(host: string, minutes: number | null): void {
    if (!host) return
    this.syncDay()
    if (minutes === null) {
      this.limits.delete(host)
      this.db.prepare('DELETE FROM limits WHERE host = ?').run(host)
    } else {
      if (!Number.isFinite(minutes)) return
      const value = Math.min(MAX_LIMIT_MINUTES, Math.max(1, Math.round(minutes)))
      this.limits.set(host, value)
      this.db.prepare('INSERT INTO limits (host, minutes) VALUES (?, ?) ON CONFLICT(host) DO UPDATE SET minutes = excluded.minutes').run(host, value)
    }
    this.extras.delete(host)
    this.db.prepare('DELETE FROM extensions WHERE host = ?').run(host)
  }

  /** « + 15 min » sur un domaine limité. */
  extend(host: string): void {
    const minutes = this.limits.get(host)
    if (minutes === undefined) return
    this.syncDay()
    const extra = extensionFor(usedBy(host, this.used), minutes)
    this.extras.set(host, extra)
    this.db.prepare('INSERT INTO extensions (day, host, extra_ms) VALUES (?, ?, ?) ON CONFLICT(day, host) DO UPDATE SET extra_ms = excluded.extra_ms').run(this.day, host, extra)
  }

  // ── Conservation ────────────────────────────────────────────────────────

  /** En jours ; 0 : sans limite. */
  get retentionDays(): number {
    const [row] = this.all<{ value: string }>("SELECT value FROM options WHERE key = 'retention_days'")
    const days = row ? Number(row.value) : DEFAULT_RETENTION_DAYS
    return Number.isInteger(days) && days >= 0 ? days : DEFAULT_RETENTION_DAYS
  }

  /** Cette durée effacerait-elle des relevés ? */
  wouldPurge(days: number): boolean {
    const first = this.firstDay()
    return days > 0 && !!first && first < addDays(this.day, -days)
  }

  setRetention(days: number): void {
    if (!Number.isInteger(days) || days < 0) return
    this.db.prepare("INSERT INTO options (key, value) VALUES ('retention_days', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(String(days))
    this.purge()
  }

  private purge(): void {
    this.db.prepare('DELETE FROM extensions WHERE day < ?').run(this.day)
    const days = this.retentionDays
    if (days > 0) this.db.prepare('DELETE FROM usage WHERE day < ?').run(addDays(this.day, -days))
    this.forgetIcons()
  }

  /** Icônes des sites qui n'ont plus aucun relevé. */
  private forgetIcons(): void {
    this.db.exec('DELETE FROM sites WHERE host NOT IN (SELECT host FROM usage)')
    const kept = new Set(this.all<{ host: string }>('SELECT host FROM sites').map((row) => row.host))
    for (const host of this.favicons.keys()) if (!kept.has(host)) this.favicons.delete(host)
  }

  /** Efface tous les relevés ; les limites restent. */
  clear(): void {
    this.syncDay()
    this.db.exec('DELETE FROM usage; DELETE FROM extensions;')
    this.forgetIcons()
    this.loadToday()
  }

  // ── Bilan ───────────────────────────────────────────────────────────────

  private firstDay(): string | null {
    return this.all<{ day: string | null }>('SELECT MIN(day) AS day FROM usage')[0]?.day ?? null
  }

  /** Semaine commençant à `start`, avec la précédente pour comparer. */
  week(start: string): ScreenTimeWeek {
    const state = this.todayState
    const rows = this.all<UsageRow>(
      'SELECT day, hour, host, active_ms AS activeMs, idle_ms AS idleMs FROM usage WHERE day >= ? AND day <= ? ORDER BY day, hour',
      addDays(start, -7),
      addDays(start, 6),
    ).map((row) => ({ ...row }))
    const limits = [...this.limits].map(([host, minutes]) => ({
      host,
      minutes,
      usedMs: usedBy(host, state.used),
      allowedMs: minutes * 60_000 + (state.extras.get(host) ?? 0),
    }))
    return {
      today: this.day,
      start,
      firstDay: this.firstDay(),
      rows,
      favicons: Object.fromEntries(this.favicons),
      limits: limits.sort((a, b) => a.host.localeCompare(b.host)),
      retentionDays: this.retentionDays,
    }
  }

  close(): void {
    if (this.closed) return
    this.closed = true
    this.db.close()
  }
}
