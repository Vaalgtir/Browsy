import { DatabaseSync } from 'node:sqlite'
import { join } from 'node:path'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({ app: { getPath: () => tmpdir() } }))
const { History } = await import('../src/main/history')

const DAY = 86_400_000

describe('History.completions', () => {
  it('regroupe les visites par site, www. compris', () => {
    const h = new History(':memory:')
    const now = Date.now()
    for (let i = 0; i < 5; i++) h.recordVisit(`https://www.instagram.com/p/${i}`, '', now)
    h.recordVisit('https://indeed.com/jobs', '', now)
    const [first, second] = h.completions('in')
    expect(first).toMatchObject({ url: 'https://www.instagram.com', visitCount: 5, isHost: true })
    expect(second).toMatchObject({ url: 'https://indeed.com', visitCount: 1 })
    expect(h.completions('www.ins')[0]?.url).toBe('https://www.instagram.com')
    expect(h.completions('stagram')).toEqual([])
    h.close()
  })

  it('cherche les pages quand le texte contient un /, sans interpréter % et _', () => {
    const h = new History(':memory:')
    h.recordVisit('https://github.com/vaalgtir/browsy', 'Browsy')
    h.recordVisit('https://github.com/other', 'Other')
    expect(h.completions('github.com/vaa').map((c) => c.url)).toEqual(['https://github.com/vaalgtir/browsy'])
    expect(h.completions('github.com/%')).toEqual([])
    expect(h.completions('git_ub')).toEqual([])
    h.close()
  })

  it('remplit la table des sites depuis un historique existant', () => {
    const file = join(mkdtempSync(join(tmpdir(), 'browsy-history-')), 'history.sqlite')
    const db = new DatabaseSync(file)
    db.exec(`CREATE TABLE pages (url TEXT PRIMARY KEY, title TEXT NOT NULL DEFAULT '', visit_count INTEGER NOT NULL DEFAULT 0, last_visit_at INTEGER NOT NULL)`)
    const now = Date.now()
    db.prepare('INSERT INTO pages VALUES (?, ?, ?, ?)').run('https://www.instagram.com/a', '', 3, now - 2 * DAY)
    db.prepare('INSERT INTO pages VALUES (?, ?, ?, ?)').run('https://instagram.com/b', '', 4, now)
    db.close()
    const h = new History(file)
    expect(h.completions('insta')).toEqual([{ url: 'https://instagram.com', visitCount: 7, lastVisitAt: now, isHost: true }])
    h.close()
  })
})
