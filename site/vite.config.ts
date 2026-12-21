import { readFileSync } from 'node:fs'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig, type Plugin } from 'vite'
import { parseChangelog, releasedEntries } from '../src/shared/changelog'

/**
 * `virtual:releases` : version de package.json et versions publiées du CHANGELOG, lues au build.
 * Seules les versions publiées entrent dans le site (jamais la section « Non publié » ni le fichier brut).
 */
function releases(): Plugin {
  const id = 'virtual:releases'
  const resolved = `\0${id}`
  const root = new URL('../', import.meta.url)
  return {
    name: 'browsy-releases',
    resolveId: (source) => (source === id ? resolved : undefined),
    load(source) {
      if (source !== resolved) return
      const changelog = new URL('CHANGELOG.md', root)
      const pkg = new URL('package.json', root)
      this.addWatchFile(changelog.pathname)
      const { version } = JSON.parse(readFileSync(pkg, 'utf8')) as { version: string }
      const entries = releasedEntries(parseChangelog(readFileSync(changelog, 'utf8'))).filter((e) => e.sections.length > 0)
      return `export const VERSION = ${JSON.stringify(version)}\nexport const RELEASES = ${JSON.stringify(entries)}\n`
    },
  }
}

export default defineConfig({
  plugins: [react(), tailwindcss(), releases()],
})
