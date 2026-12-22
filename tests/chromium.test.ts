import { describe, expect, it } from 'vitest'
import { compareDotted, electronUpgrade, updatePopupKind, type ElectronRelease } from '../src/shared/chromium'
import type { ChromiumState, UpdateState } from '../src/shared/ipc'

const releases: ElectronRelease[] = [
  { version: '47.0.0-nightly.20261221', chrome: '162.0.8224.0', date: '2026-12-21' },
  { version: '46.0.0-beta.3', chrome: '158.0.8100.10', date: '2026-12-20' },
  { version: '45.8.2', chrome: '156.0.8078.159', date: '2026-12-18' },
  { version: '45.8.1', chrome: '156.0.8078.157', date: '2026-12-17' },
  { version: '44.9.0', chrome: '154.0.7900.200', date: '2026-12-15' },
]

describe('compareDotted', () => {
  it('compare numériquement chaque segment', () => {
    expect(compareDotted('156.0.8078.159', '156.0.8078.157')).toBeGreaterThan(0)
    expect(compareDotted('156.0.8078.9', '156.0.8078.10')).toBeLessThan(0)
    expect(compareDotted('156.0.8078.159', '156.0.8078.159')).toBe(0)
  })
})

describe('electronUpgrade', () => {
  it('propose la release stable au Chromium le plus récent, sans les préversions', () => {
    expect(electronUpgrade(releases, '156.0.8078.157')?.version).toBe('45.8.2')
  })

  it('ne propose rien quand le Chromium embarqué est le plus récent', () => {
    expect(electronUpgrade(releases, '156.0.8078.159')).toBeNull()
  })

  it('à Chromium égal, retient la version d’Electron la plus haute', () => {
    const same = [...releases, { version: '45.8.3', chrome: '156.0.8078.159', date: '2026-12-19' }]
    expect(electronUpgrade(same, '156.0.8078.100')?.version).toBe('45.8.3')
  })

  it('ignore les entrées sans version de Chromium exploitable', () => {
    expect(electronUpgrade([{ version: '50.0.0', chrome: '', date: '' }], '1.0.0')).toBeNull()
  })
})

describe('updatePopupKind', () => {
  const chromium = (patch: Partial<ChromiumState> = {}): ChromiumState => ({
    current: '156.0.8078.157',
    electron: '45.8.1',
    upgrade: { electron: '45.8.2', chrome: '156.0.8078.159', date: '2026-12-18', pageUrl: '' },
    chromeStable: null,
    checking: false,
    checkedAt: 1,
    error: null,
    dismissed: false,
    ...patch,
  })
  const update = (patch: Partial<UpdateState>): UpdateState => ({
    current: '0.1.4',
    installPath: null,
    cannotInstall: null,
    status: 'up-to-date',
    latest: null,
    progress: 0,
    error: null,
    checkedAt: 1,
    dismissed: false,
    chromium: chromium(),
    ...patch,
  })

  it('donne la priorité à la mise à jour de Browsy', () => {
    expect(updatePopupKind(update({ status: 'available' }))).toBe('browsy')
  })

  it('affiche l’alerte Chromium quand Browsy est à jour ou sa pop-up fermée', () => {
    expect(updatePopupKind(update({}))).toBe('chromium')
    expect(updatePopupKind(update({ status: 'available', dismissed: true }))).toBe('chromium')
  })

  it('n’affiche rien quand Chromium est à jour ou son alerte fermée', () => {
    expect(updatePopupKind(update({ chromium: chromium({ upgrade: null }) }))).toBeNull()
    expect(updatePopupKind(update({ chromium: chromium({ dismissed: true }) }))).toBeNull()
  })
})
