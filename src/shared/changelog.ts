/**
 * Lecture de CHANGELOG.md (format Keep a Changelog, en français) et comparaison de versions.
 * Partagé par l'app (notes avant mise à jour), le site vitrine et le script de release.
 */

export const BREAKING_HEADING = '⚠️ Changements cassants'

export interface ChangelogSection {
  title: string
  items: string[]
}

export interface ChangelogEntry {
  /** « 0.2.0 », ou « Non publié ». */
  version: string
  date: string | null
  /** Paragraphes d'introduction, avant la première rubrique. */
  intro: string[]
  sections: ChangelogSection[]
  breaking: boolean
}

const VERSION_HEADING = /^## \[([^\]]+)\](?:\s*[—–-]\s*(\S+))?/

/** Découpe le changelog en versions, de la plus récente à la plus ancienne (ordre du fichier). */
export function parseChangelog(markdown: string): ChangelogEntry[] {
  const entries: ChangelogEntry[] = []
  let entry: ChangelogEntry | null = null
  let section: ChangelogSection | null = null
  for (const raw of markdown.split(/\r?\n/)) {
    const line = raw.trimEnd()
    const heading = VERSION_HEADING.exec(line)
    if (heading) {
      entry = { version: heading[1].trim(), date: heading[2] ?? null, intro: [], sections: [], breaking: false }
      section = null
      entries.push(entry)
      continue
    }
    if (!entry) continue
    if (line.startsWith('### ')) {
      section = { title: line.slice(4).trim(), items: [] }
      entry.sections.push(section)
      if (isBreakingTitle(section.title)) entry.breaking = true
      continue
    }
    const item = /^[-*] (.*)$/.exec(line)
    if (item && section) section.items.push(item[1])
    else if (/^\s+\S/.test(line) && section?.items.length) section.items[section.items.length - 1] += ` ${line.trim()}`
    else if (line && !section) entry.intro.push(line)
  }
  for (const e of entries) e.sections = e.sections.filter((s) => s.items.length > 0)
  for (const e of entries) e.breaking = e.sections.some((s) => isBreakingTitle(s.title))
  return entries
}

function isBreakingTitle(title: string): boolean {
  return /cassant|breaking/i.test(title)
}

/** Versions publiées uniquement (sans « Non publié »). */
export function releasedEntries(entries: ChangelogEntry[]): ChangelogEntry[] {
  return entries.filter((e) => parseVersion(e.version) !== null)
}

function parseVersion(version: string): [number, number, number] | null {
  const m = /^v?(\d+)\.(\d+)\.(\d+)/.exec(version.trim())
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null
}

/** Compare deux versions x.y.z : négatif si a < b, 0 si égales, positif si a > b. Une version illisible vaut 0.0.0. */
export function compareVersions(a: string, b: string): number {
  const va = parseVersion(a) ?? [0, 0, 0]
  const vb = parseVersion(b) ?? [0, 0, 0]
  for (let i = 0; i < 3; i++) if (va[i] !== vb[i]) return va[i] - vb[i]
  return 0
}

/** Versions strictement plus récentes que `current` et au plus égales à `latest`, la plus récente d'abord. */
export function notesBetween(entries: ChangelogEntry[], current: string, latest: string): ChangelogEntry[] {
  return releasedEntries(entries)
    .filter((e) => compareVersions(e.version, current) > 0 && compareVersions(e.version, latest) <= 0)
    .sort((a, b) => compareVersions(b.version, a.version))
}

/** Markdown d'une version, sans son titre : sert aux notes de la release GitHub. */
export function entryMarkdown(entry: ChangelogEntry): string {
  const parts: string[] = []
  if (entry.intro.length) parts.push(entry.intro.join('\n'))
  // Les changements cassants d'abord.
  const sections = [...entry.sections].sort((a, b) => Number(isBreakingTitle(b.title)) - Number(isBreakingTitle(a.title)))
  for (const s of sections) parts.push(`### ${s.title}\n\n${s.items.map((i) => `- ${i}`).join('\n')}`)
  return parts.join('\n\n')
}
