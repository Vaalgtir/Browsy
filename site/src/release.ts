import { RELEASES, VERSION } from 'virtual:releases'

/** Version et versions publiées du changelog, lues au build (voir vite.config.ts). */
export { RELEASES, VERSION }
export const RELEASE_DATE = RELEASES.find((e) => e.version === VERSION)?.date ?? null

export const REPO_URL = 'https://github.com/Vaalgtir/Browsy'
export const DOWNLOAD_URL = `${REPO_URL}/releases/latest/download/Browsy-mac-arm64.zip`
export const RELEASES_URL = `${REPO_URL}/releases`
export const INSTALL_COMMAND = 'curl -fsSL https://browsy.doug-apes.fr/install.sh | sh'

export function formatDate(iso: string | null): string {
  if (!iso) return ''
  const date = new Date(`${iso}T12:00:00`)
  return Number.isNaN(date.getTime()) ? iso : date.toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' })
}
