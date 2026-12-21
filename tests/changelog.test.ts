import { readdirSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { compareVersions, entryMarkdown, notesBetween, parseChangelog, releasedEntries } from '../src/shared/changelog'

const SAMPLE = `# Changelog

Intro du fichier, ignorée.

## [Non publié]

### Ajouts

- Une chose en cours.

## [0.3.0] — 2027-02-01

### Ajouts

- Nouvelle fonction,
  sur deux lignes.

### ⚠️ Changements cassants

- Le format de l'état change.

## [0.2.0] — 2027-01-10

Petite version.

### Corrections

- Un bug.

### Modifications

## [0.1.0] — 2026-12-21

### Ajouts

- Première version.
`

describe('parseChangelog', () => {
  const entries = parseChangelog(SAMPLE)

  it('lit chaque version, sa date et ses rubriques', () => {
    expect(entries.map((e) => e.version)).toEqual(['Non publié', '0.3.0', '0.2.0', '0.1.0'])
    expect(entries[1].date).toBe('2027-02-01')
    expect(entries[0].date).toBeNull()
    expect(entries[1].sections.map((s) => s.title)).toEqual(['Ajouts', '⚠️ Changements cassants'])
  })

  it('recolle les éléments sur plusieurs lignes et garde l’introduction', () => {
    expect(entries[1].sections[0].items).toEqual(['Nouvelle fonction, sur deux lignes.'])
    expect(entries[2].intro).toEqual(['Petite version.'])
  })

  it('écarte les rubriques vides et repère les changements cassants', () => {
    expect(entries[2].sections.map((s) => s.title)).toEqual(['Corrections'])
    expect(entries.map((e) => e.breaking)).toEqual([false, true, false, false])
  })

  it('met les changements cassants en tête des notes de release', () => {
    expect(entryMarkdown(entries[1]).startsWith('### ⚠️ Changements cassants')).toBe(true)
  })

  it('lit le vrai CHANGELOG.md, avec une section pour la version de package.json', () => {
    const real = parseChangelog(readFileSync('CHANGELOG.md', 'utf8'))
    const { version } = JSON.parse(readFileSync('package.json', 'utf8'))
    expect(real[0].version).toBe('Non publié')
    expect(releasedEntries(real)[0].version).toBe(version)
    expect(releasedEntries(real)[0].sections.length).toBeGreaterThan(0)
  })
})

describe('compareVersions', () => {
  it('compare numériquement, préfixe v toléré', () => {
    expect(compareVersions('0.10.0', '0.9.9')).toBeGreaterThan(0)
    expect(compareVersions('v1.2.3', '1.2.3')).toBe(0)
    expect(compareVersions('1.0.0', '1.0.1')).toBeLessThan(0)
    expect(compareVersions('n’importe quoi', '0.0.1')).toBeLessThan(0)
  })
})

describe('notesBetween', () => {
  it('donne les versions après l’installée, jusqu’à la dernière, la plus récente d’abord', () => {
    const entries = parseChangelog(SAMPLE)
    expect(notesBetween(entries, '0.1.0', '0.3.0').map((e) => e.version)).toEqual(['0.3.0', '0.2.0'])
    expect(notesBetween(entries, '0.2.0', '0.2.0')).toEqual([])
  })
})

describe('aucune mention d’Arc sur le site', () => {
  // Le site vitrine affiche les versions publiées du changelog : ni Arc ni ses noms de fonctionnalités (risque juridique).
  const FORBIDDEN = /\bArc\b|Air Traffic Control|Little Arc/i

  it('dans les versions publiées du changelog', () => {
    for (const entry of releasedEntries(parseChangelog(readFileSync('CHANGELOG.md', 'utf8')))) {
      const text = [...entry.intro, ...entry.sections.flatMap((s) => s.items)].join('\n')
      expect(text, `version ${entry.version}`).not.toMatch(FORBIDDEN)
    }
  })

  it('dans les sources du site', () => {
    const files = ['site/index.html', 'site/public/install.sh', ...readdirSync('site/src').map((f) => `site/src/${f}`)]
    for (const file of files) expect(readFileSync(file, 'utf8'), file).not.toMatch(FORBIDDEN)
  })
})
