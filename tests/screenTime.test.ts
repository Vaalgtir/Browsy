import { tmpdir } from 'node:os'
import { describe, expect, it, vi } from 'vitest'
import {
  EXTENSION_MS,
  activeTotal,
  addDays,
  changeFrom,
  classify,
  covers,
  dailyAverage,
  dayKey,
  formatDuration,
  parseDomain,
  rankSites,
  trackedHost,
  weekStart,
} from '../src/shared/screenTime'

vi.mock('electron', () => ({ app: { getPath: () => tmpdir() } }))
const { ScreenTime } = await import('../src/main/ScreenTime')

const MIN = 60_000

/** Base en mémoire, avec une horloge qu'on avance. Lundi 28 décembre 2026, 10 h. */
function setup(start = new Date(2026, 11, 28, 10)) {
  const clock = { now: start.getTime() }
  return { clock, st: new ScreenTime(':memory:', () => clock.now) }
}

describe('règles', () => {
  it('classe une page : active, inactive ou non comptée', () => {
    expect(classify({ focused: true, video: false, idleSeconds: 5 })).toBe('active')
    expect(classify({ focused: true, video: false, idleSeconds: 120 })).toBe('idle')
    expect(classify({ focused: true, video: true, idleSeconds: 900 })).toBe('active')
    expect(classify({ focused: false, video: true, idleSeconds: 0 })).toBe('active')
    expect(classify({ focused: false, video: false, idleSeconds: 0 })).toBeNull()
  })

  it('ne suit que les sites web et rattache les sous-domaines à une limite', () => {
    expect(trackedHost('https://www.youtube.com/watch?v=1')).toBe('youtube.com')
    expect(trackedHost('file:///Users/x/a.html')).toBe('')
    expect(trackedHost('chrome-extension://abc/popup.html')).toBe('')
    expect(covers('youtube.com', 'music.youtube.com')).toBe(true)
    expect(covers('youtube.com', 'notyoutube.com')).toBe(false)
    expect(covers('music.youtube.com', 'youtube.com')).toBe(false)
  })

  it('lit un domaine saisi à la main', () => {
    expect(parseDomain(' https://www.YouTube.com/feed ')).toBe('youtube.com')
    expect(parseDomain('exemple.com:8080/a')).toBe('exemple.com')
    expect(parseDomain('youtube')).toBe('')
    expect(parseDomain('pas un domaine.com')).toBe('')
    expect(parseDomain('')).toBe('')
  })

  it('calcule les jours et les semaines, changements de mois, d’année et d’heure compris', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01')
    expect(addDays('2026-03-28', 2)).toBe('2026-03-30')
    expect(weekStart('2026-12-28')).toBe('2026-12-28')
    expect(weekStart('2027-01-03')).toBe('2026-12-28')
    expect(dayKey(new Date(2026, 0, 5, 23, 59))).toBe('2026-01-05')
  })

  it('formate les durées sans arrondir vers le haut', () => {
    expect([0, 20_000, 32.9 * MIN, 60 * MIN, 65 * MIN].map(formatDuration)).toEqual(['0 min', '< 1 min', '32 min', '1 h', '1 h 05'])
  })
})

describe('relevés et bilans', () => {
  it('range par heure, sépare actif et inactif, classe les sites', () => {
    const { clock, st } = setup()
    st.record('a.com', 'active', 10 * MIN)
    st.record('a.com', 'idle', 3 * MIN)
    clock.now += 60 * MIN
    st.record('a.com', 'active', 5 * MIN)
    st.record('b.com', 'active', 20 * MIN)
    const { rows } = st.week('2026-12-28')
    expect(rows.filter((r) => r.host === 'a.com').map((r) => [r.hour, r.activeMs, r.idleMs])).toEqual([
      [10, 10 * MIN, 3 * MIN],
      [11, 5 * MIN, 0],
    ])
    expect(rankSites(rows).map((s) => [s.host, s.activeMs])).toEqual([
      ['b.com', 20 * MIN],
      ['a.com', 15 * MIN],
    ])
    expect(activeTotal(rows)).toBe(35 * MIN)
    st.close()
  })

  it('compare la moyenne à celle de la semaine précédente, jours à venir exclus', () => {
    const { clock, st } = setup(new Date(2026, 11, 21, 10))
    st.record('a.com', 'active', 70 * MIN)
    clock.now = new Date(2026, 11, 28, 10).getTime()
    st.record('a.com', 'active', 10 * MIN)
    clock.now = new Date(2026, 11, 29, 10).getTime()
    st.record('a.com', 'active', 20 * MIN)
    const week = st.week('2026-12-28')
    const current = dailyAverage(week.rows, week.start, week.today, week.firstDay)
    const previous = dailyAverage(week.rows, '2026-12-21', week.today, week.firstDay)
    expect(current).toBe(15 * MIN)
    expect(previous).toBe(10 * MIN)
    expect(changeFrom(current, previous)).toBeCloseTo(0.5)
    expect(changeFrom(current, 0)).toBeNull()
    st.close()
  })
})

describe('limites', () => {
  it('bloque à la limite sur le temps actif, sous-domaines compris', () => {
    const { st } = setup()
    st.setLimit('youtube.com', 30)
    st.record('youtube.com', 'active', 20 * MIN)
    st.record('youtube.com', 'idle', 60 * MIN)
    expect(st.blockFor('https://www.youtube.com/')).toBeNull()
    st.record('music.youtube.com', 'active', 10 * MIN)
    expect(st.blockFor('https://music.youtube.com/a')).toEqual({ host: 'youtube.com', usedMs: 30 * MIN, limitMs: 30 * MIN })
    expect(st.blockFor('https://github.com/')).toBeNull()
    expect(st.usageFor('https://www.youtube.com/')).toEqual({ usedMs: 30 * MIN, limit: { host: 'youtube.com', minutes: 30, allowedMs: 30 * MIN } })
    st.setLimit('youtube.com', null)
    expect(st.blockFor('https://www.youtube.com/')).toBeNull()
    st.close()
  })

  it('donne 15 vraies minutes, même après un gros dépassement, autant de fois que voulu', () => {
    const { st } = setup()
    st.record('a.com', 'active', 60 * MIN)
    st.setLimit('a.com', 10)
    for (let i = 0; i < 3; i++) {
      expect(st.blockFor('https://a.com/')).not.toBeNull()
      st.extend('a.com')
      st.record('a.com', 'active', EXTENSION_MS - 1000)
      expect(st.blockFor('https://a.com/')).toBeNull()
      st.record('a.com', 'active', 1000)
    }
    expect(st.blockFor('https://a.com/')).not.toBeNull()
    st.close()
  })

  it('repart de zéro à minuit, rallonges comprises', () => {
    const { clock, st } = setup(new Date(2026, 11, 28, 23, 59))
    st.setLimit('a.com', 10)
    st.record('a.com', 'active', 10 * MIN)
    st.extend('a.com')
    st.record('a.com', 'active', 15 * MIN)
    expect(st.blockFor('https://a.com/')).not.toBeNull()
    clock.now += 2 * MIN
    expect(st.blockFor('https://a.com/')).toBeNull()
    st.record('a.com', 'active', 10 * MIN)
    expect(st.blockFor('https://a.com/')).not.toBeNull()
    st.close()
  })
})

describe('conservation', () => {
  it('garde un an par défaut, et efface au changement de jour ou de durée', () => {
    const { clock, st } = setup()
    st.record('vieux.com', 'active', MIN)
    st.setFavicon('vieux.com', 'https://vieux.com/i.png')
    clock.now = new Date(2027, 11, 28, 10).getTime()
    expect(st.week('2026-12-28').rows).toHaveLength(1)
    clock.now = new Date(2027, 11, 29, 10).getTime()
    const week = st.week('2026-12-28')
    expect(week).toMatchObject({ retentionDays: 365, rows: [], firstDay: null, favicons: {} })
    st.close()
  })

  it('raccourcit la durée, ou garde tout sans limite', () => {
    const { clock, st } = setup()
    st.setRetention(0)
    st.record('a.com', 'active', MIN)
    clock.now = new Date(2030, 0, 1, 10).getTime()
    st.record('a.com', 'active', MIN)
    expect(st.week('2026-12-28').rows).toHaveLength(1)
    expect(st.wouldPurge(0)).toBe(false)
    expect(st.wouldPurge(30)).toBe(true)
    st.setRetention(30)
    expect(st.week('2026-12-28')).toMatchObject({ rows: [], firstDay: '2030-01-01', retentionDays: 30 })
    st.close()
  })

  it('efface les relevés mais garde les limites', () => {
    const { st } = setup()
    st.setLimit('a.com', 1)
    st.record('a.com', 'active', MIN)
    st.clear()
    expect(st.blockFor('https://a.com/')).toBeNull()
    expect(st.week('2026-12-28')).toMatchObject({ rows: [], limits: [{ host: 'a.com', minutes: 1, usedMs: 0 }] })
    st.close()
  })
})
