import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { app } from 'electron'
import { type CompletionCandidate, stripTyped } from '../shared/autocomplete'

export interface HistoryEntry {
  url: string
  title: string
  visitCount: number
  lastVisitAt: number
}

/** Historique de navigation en SQLite (node:sqlite), avec recherche plein texte FTS5. */
export class History {
  private readonly db: DatabaseSync

  constructor(file = join(app.getPath('userData'), 'history.sqlite')) {
    this.db = new DatabaseSync(file)
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      CREATE TABLE IF NOT EXISTS pages (
        url TEXT PRIMARY KEY,
        title TEXT NOT NULL DEFAULT '',
        visit_count INTEGER NOT NULL DEFAULT 0,
        last_visit_at INTEGER NOT NULL
      );
      CREATE VIRTUAL TABLE IF NOT EXISTS pages_fts USING fts5(url, title, content='pages', content_rowid='rowid', tokenize='unicode61 remove_diacritics 2');
      CREATE TRIGGER IF NOT EXISTS pages_ai AFTER INSERT ON pages BEGIN
        INSERT INTO pages_fts(rowid, url, title) VALUES (new.rowid, new.url, new.title);
      END;
      CREATE TRIGGER IF NOT EXISTS pages_au AFTER UPDATE ON pages BEGIN
        INSERT INTO pages_fts(pages_fts, rowid, url, title) VALUES ('delete', old.rowid, old.url, old.title);
        INSERT INTO pages_fts(rowid, url, title) VALUES (new.rowid, new.url, new.title);
      END;
      CREATE TABLE IF NOT EXISTS hosts (
        host TEXT PRIMARY KEY,
        origin TEXT NOT NULL,
        visit_count INTEGER NOT NULL DEFAULT 0,
        last_visit_at INTEGER NOT NULL
      );
    `)
    this.backfillHosts()
  }

  /** Remplit une fois la table des sites depuis un historique antérieur à son ajout. */
  private backfillHosts(): void {
    const has = (table: string) => this.db.prepare(`SELECT 1 FROM ${table} LIMIT 1`).get() !== undefined
    if (has('hosts') || !has('pages')) return
    const rows = this.db.prepare('SELECT url, visit_count AS visitCount, last_visit_at AS lastVisitAt FROM pages').all() as unknown as {
      url: string
      visitCount: number
      lastVisitAt: number
    }[]
    const byHost = new Map<string, { origin: string; visitCount: number; lastVisitAt: number }>()
    for (const row of rows) {
      const site = siteOf(row.url)
      if (!site) continue
      const entry = byHost.get(site.host)
      if (!entry) byHost.set(site.host, { origin: site.origin, visitCount: row.visitCount, lastVisitAt: row.lastVisitAt })
      else {
        entry.visitCount += row.visitCount
        if (row.lastVisitAt > entry.lastVisitAt) Object.assign(entry, { origin: site.origin, lastVisitAt: row.lastVisitAt })
      }
    }
    const insert = this.db.prepare('INSERT OR IGNORE INTO hosts (host, origin, visit_count, last_visit_at) VALUES (?, ?, ?, ?)')
    this.db.exec('BEGIN')
    try {
      for (const [host, e] of byHost) insert.run(host, e.origin, e.visitCount, e.lastVisitAt)
      this.db.exec('COMMIT')
    } catch (error) {
      this.db.exec('ROLLBACK')
      throw error
    }
  }

  recordVisit(url: string, title: string, now = Date.now()): void {
    if (!/^https?:/.test(url)) return
    this.db
      .prepare(
        `INSERT INTO pages (url, title, visit_count, last_visit_at) VALUES (?, ?, 1, ?)
         ON CONFLICT(url) DO UPDATE SET visit_count = visit_count + 1, last_visit_at = excluded.last_visit_at,
           title = CASE WHEN excluded.title <> '' THEN excluded.title ELSE title END`,
      )
      .run(url, title, now)
    const site = siteOf(url)
    if (!site) return
    this.db
      .prepare(
        `INSERT INTO hosts (host, origin, visit_count, last_visit_at) VALUES (?, ?, 1, ?)
         ON CONFLICT(host) DO UPDATE SET visit_count = visit_count + 1, last_visit_at = excluded.last_visit_at, origin = excluded.origin`,
      )
      .run(site.host, site.origin, now)
  }

  updateTitle(url: string, title: string): void {
    if (title) this.db.prepare('UPDATE pages SET title = ? WHERE url = ? AND title <> ?').run(title, url, title)
  }

  /** Recherche par préfixes de mots, classée par fréquence et récence. */
  search(query: string, limit = 8): HistoryEntry[] {
    const terms = query
      .toLowerCase()
      .split(/[^\p{L}\p{N}]+/u)
      .filter(Boolean)
      .map((t) => `"${t}"*`)
    if (!terms.length) return []
    const rows = this.db
      .prepare(
        `SELECT p.url, p.title, p.visit_count AS visitCount, p.last_visit_at AS lastVisitAt
         FROM pages_fts f JOIN pages p ON p.rowid = f.rowid
         WHERE pages_fts MATCH ?
         ORDER BY (p.visit_count * 1.0) / (1 + (? - p.last_visit_at) / 86400000.0) DESC
         LIMIT ?`,
      )
      .all(terms.join(' '), Date.now(), limit)
    return rows as unknown as HistoryEntry[]
  }

  /**
   * Sites (ou, si le texte contient « / », pages) dont l'adresse commence par le texte tapé,
   * schéma et `www.` ignorés : candidats à la complétion inline.
   */
  completions(typed: string, limit = 8): CompletionCandidate[] {
    const { rest } = stripTyped(typed.trim())
    if (!rest || /\s/.test(rest)) return []
    const like = rest.toLowerCase().replace(/[\\%_]/g, (c) => `\\${c}`) + '%'
    const order = 'ORDER BY (visit_count * 1.0) / (1 + (? - last_visit_at) / 86400000.0) DESC LIMIT ?'
    const now = Date.now()
    if (!rest.includes('/')) {
      const rows = this.db
        .prepare(`SELECT origin AS url, visit_count AS visitCount, last_visit_at AS lastVisitAt FROM hosts WHERE host LIKE ? ESCAPE '\\' ${order}`)
        .all(like, now, limit) as unknown as Omit<CompletionCandidate, 'isHost'>[]
      return rows.map((r) => ({ ...r, isHost: true }))
    }
    const rows = this.db
      .prepare(
        `SELECT url, visit_count AS visitCount, last_visit_at AS lastVisitAt FROM pages
         WHERE url LIKE 'https://' || ?1 ESCAPE '\\' OR url LIKE 'http://' || ?1 ESCAPE '\\'
            OR url LIKE 'https://www.' || ?1 ESCAPE '\\' OR url LIKE 'http://www.' || ?1 ESCAPE '\\'
         ORDER BY (visit_count * 1.0) / (1 + (?2 - last_visit_at) / 86400000.0) DESC LIMIT ?3`,
      )
      .all(like, now, limit) as unknown as Omit<CompletionCandidate, 'isHost'>[]
    return rows.map((r) => ({ ...r, isHost: false }))
  }

  /** Dernières pages visitées. */
  recent(limit = 50): HistoryEntry[] {
    return this.db
      .prepare('SELECT url, title, visit_count AS visitCount, last_visit_at AS lastVisitAt FROM pages ORDER BY last_visit_at DESC LIMIT ?')
      .all(limit) as unknown as HistoryEntry[]
  }

  close(): void {
    this.db.close()
  }
}

/** Site d'une URL : host sans `www.` (clé de regroupement) et origine telle que visitée. */
function siteOf(url: string): { host: string; origin: string } | null {
  try {
    const u = new URL(url)
    if (!/^https?:$/.test(u.protocol) || !u.host) return null
    return { host: u.host.toLowerCase().replace(/^www\./, ''), origin: u.origin }
  } catch {
    return null
  }
}
