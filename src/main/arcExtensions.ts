import { existsSync, readdirSync } from 'node:fs'
import { cp, rm } from 'node:fs/promises'
import { homedir } from 'node:os'
import { basename, join } from 'node:path'
import type { Session } from 'electron'
import type { Id } from '../shared/model'
import type { ArcExtensionInstall } from './arcImport'

const ARC_USER_DATA = join(homedir(), 'Library/Application Support/Arc/User Data')

/**
 * Phase 0 : charge en lecture seule les extensions déjà installées dans Arc,
 * pour tester leur compatibilité sans passer par le Web Store.
 */
export async function loadArcExtensions(session: Session): Promise<void> {
  if (!existsSync(ARC_USER_DATA)) return
  const seen = new Set<string>()
  const profiles = readdirSync(ARC_USER_DATA).filter((name) => existsSync(join(ARC_USER_DATA, name, 'Extensions')))
  for (const profile of profiles) {
    const root = join(ARC_USER_DATA, profile, 'Extensions')
    for (const id of readdirSync(root)) {
      if (seen.has(id) || id.startsWith('.')) continue
      const versions = readdirSync(join(root, id)).filter((v) => existsSync(join(root, id, v, 'manifest.json')))
      const latest = versions.sort().at(-1)
      if (!latest) continue
      seen.add(id)
      try {
        const ext = await session.extensions.loadExtension(join(root, id, latest), { allowFileAccess: true })
        console.log(`[arc] chargée : ${ext.name} (${id})`)
      } catch (error) {
        console.warn(`[arc] échec : ${id}`, error)
      }
    }
  }
}

/**
 * Copie les extensions d'Arc dans le dossier d'extensions de leur profil Browsy
 * (même structure « <id>/<version>/ » que le Web Store), puis les charge dans la session.
 * Une extension déjà présente dans le profil n'est ni écrasée ni rechargée.
 * Renvoie le nombre d'extensions ajoutées.
 */
export async function installArcExtensions(
  installs: ArcExtensionInstall[],
  extensionsPathOf: (profileId: Id) => string,
  sessionOf: (profileId: Id) => Promise<Session>,
): Promise<number> {
  let added = 0
  for (const ext of installs) {
    const dest = join(extensionsPathOf(ext.profileId), ext.id)
    if (existsSync(dest)) continue
    const versionDir = join(dest, basename(ext.path))
    try {
      await cp(ext.path, versionDir, { recursive: true })
      // La session d'un profil pas encore ouvert charge tout son dossier à sa création.
      const ses = await sessionOf(ext.profileId)
      if (!ses.extensions.getExtension(ext.id)) {
        const loaded = await ses.extensions.loadExtension(versionDir)
        if (loaded.manifest.manifest_version === 3 && loaded.manifest.background?.service_worker) {
          await ses.serviceWorkers.startWorkerForScope(`chrome-extension://${loaded.id}`).catch(() => undefined)
        }
      }
      added++
    } catch (error) {
      await rm(dest, { recursive: true, force: true })
      console.warn(`[arc] extension non importée : ${ext.id}`, error)
    }
  }
  return added
}
