// Notes de la release GitHub d'une version, tirées de CHANGELOG.md.
// Usage : npm run -s changelog:notes -- <version>   (Node 24 lit le TypeScript directement)
// Sort en erreur si la version n'a pas de section : la CI s'en sert aussi comme vérification.
import { readFileSync } from 'node:fs'
import { entryMarkdown, parseChangelog } from '../src/shared/changelog.ts'

const version = process.argv[2]?.replace(/^v/, '')
if (!version) {
  console.error('Usage : node scripts/changelog-notes.ts <version>')
  process.exit(2)
}
const changelog = readFileSync(new URL('../CHANGELOG.md', import.meta.url), 'utf8')
const entry = parseChangelog(changelog).find((e) => e.version === version)
if (!entry) {
  console.error(`CHANGELOG.md n'a pas de section « ## [${version}] — date ».`)
  process.exit(1)
}
if (!entry.sections.length) {
  console.error(`La section ${version} de CHANGELOG.md est vide.`)
  process.exit(1)
}
console.log(entryMarkdown(entry))
