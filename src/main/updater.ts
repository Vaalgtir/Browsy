import { execFile, spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { once } from 'node:events'
import { constants, createWriteStream, existsSync } from 'node:fs'
import { access, mkdtemp, readFile, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'
import { promisify } from 'node:util'
import { app, net } from 'electron'
import { compareVersions, notesBetween, parseChangelog, type ChangelogEntry } from '../shared/changelog'
import { electronUpgrade, updatePopupKind, type ElectronRelease } from '../shared/chromium'
import type { ChromiumState, UpdateState } from '../shared/ipc'
import bundledChangelog from '../../CHANGELOG.md?raw'

const run = promisify(execFile)

const REPO = 'Vaalgtir/Browsy'
/** Dernière release publiée. BROWSY_UPDATE_FEED : JSON au même format, pour les tests. */
const FEED = process.env.BROWSY_UPDATE_FEED ?? `https://api.github.com/repos/${REPO}/releases/latest`
/** Releases d'Electron avec le Chromium de chacune. BROWSY_ELECTRON_FEED : même format, pour les tests. */
const ELECTRON_FEED = process.env.BROWSY_ELECTRON_FEED ?? 'https://releases.electronjs.org/releases.json'
/** Dernière version stable de Chrome pour macOS (indicative). */
const CHROME_FEED = process.env.BROWSY_CHROME_FEED ?? 'https://versionhistory.googleapis.com/v1/chrome/platforms/mac_arm64/channels/stable/versions?pageSize=1'
const ZIP_ASSET = 'Browsy-mac-arm64.zip'
const FIRST_CHECK_MS = 30_000
const CHECK_EVERY_MS = 6 * 60 * 60 * 1000

interface Release {
  tag_name: string
  html_url?: string
  body?: string
  assets: { name: string; browser_download_url: string }[]
}

/**
 * Script lancé détaché, qui survit à Browsy : attend la fin du processus, remplace
 * Browsy.app (étape swap) puis rouvre l'application quand la nouvelle version est en place (étape open).
 * Quand le dossier n'est modifiable qu'en administrateur, swap tourne en root et open en utilisateur.
 */
const SWAP_SCRIPT = `#!/bin/sh
STEP="$1" PID="$2" TARGET="$3" NEW="$4" VERSION="$5" TMP="$6"
while kill -0 "$PID" 2>/dev/null; do sleep 0.2; done
if [ "$STEP" != open ]; then
  OLD="$TARGET.ancienne-version"
  rm -rf "$OLD"
  if mv "$TARGET" "$OLD"; then
    if mv "$NEW" "$TARGET"; then rm -rf "$OLD"; else mv "$OLD" "$TARGET"; fi
  fi
  xattr -dr com.apple.quarantine "$TARGET" 2>/dev/null
fi
if [ "$STEP" != swap ]; then
  i=0
  while [ $i -lt 150 ] && [ "$(/usr/libexec/PlistBuddy -c 'Print :CFBundleShortVersionString' "$TARGET/Contents/Info.plist" 2>/dev/null)" != "$VERSION" ]; do
    sleep 0.2
    i=$((i + 1))
  done
  open "$TARGET"
  rm -rf "$TMP"
fi
`

/** Browsy.app qui contient l'exécutable en cours, ou null en développement. */
function installedBundle(): string | null {
  if (!app.isPackaged) return null
  const bundle = resolve(process.execPath, '../../..')
  return bundle.endsWith('.app') ? bundle : null
}

function cannotInstallReason(bundle: string | null): string | null {
  if (!bundle) return 'Mise à jour automatique indisponible en mode développement.'
  // App Translocation : macOS lance une app téléchargée depuis une copie temporaire en lecture seule.
  if (bundle.includes('/AppTranslocation/')) return 'Déplace Browsy dans Applications (ou ~/Applications) pour pouvoir le mettre à jour.'
  return null
}

const quote = (s: string) => `'${s.replace(/'/g, `'\\''`)}'`
const appleScriptString = (s: string) => `"${s.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`

/** Vérifie les nouvelles versions sur GitHub, télécharge et remplace Browsy.app à son emplacement actuel. */
export class Updater {
  readonly state: UpdateState
  private release: Release | null = null
  private lastProgressSent = 0

  constructor(
    private readonly onChange: () => void,
    private readonly autoCheck: () => boolean,
  ) {
    const installPath = installedBundle()
    this.state = {
      current: app.getVersion(),
      installPath,
      cannotInstall: cannotInstallReason(installPath),
      status: 'idle',
      latest: null,
      progress: 0,
      error: null,
      checkedAt: null,
      dismissed: false,
      chromium: {
        current: process.versions.chrome,
        electron: process.versions.electron,
        upgrade: null,
        chromeStable: null,
        checking: false,
        checkedAt: null,
        error: null,
        dismissed: false,
      },
    }
  }

  /**
   * Vérifications automatiques, au lancement puis toutes les 6 heures. Browsy : app installée, ou flux de test.
   * Chromium : toujours, mode développement compris (c'est là qu'on passe à un Electron plus récent).
   */
  start(): void {
    const browsy = app.isPackaged || !!process.env.BROWSY_UPDATE_FEED
    const auto = () => {
      if (!this.autoCheck()) return
      if (browsy && (this.state.status === 'idle' || this.state.status === 'up-to-date' || this.state.status === 'updated')) void this.check()
      else void this.checkChromium()
    }
    setTimeout(auto, FIRST_CHECK_MS)
    setInterval(auto, CHECK_EVERY_MS)
  }

  /**
   * Premier lancement après une mise à jour (version plus récente que celle du dernier lancement) :
   * pop-up « Nouveautés » avec les notes des versions reçues.
   */
  announceUpdate(previous: string | undefined): void {
    if (!previous || compareVersions(this.state.current, previous) <= 0) return
    const notes = notesBetween(parseChangelog(bundledChangelog), previous, this.state.current)
    this.set({ status: 'updated', latest: { version: this.state.current, notes, pageUrl: releasePage(this.state.current) }, dismissed: false })
  }

  /** Changelog embarqué, pour Réglages › À propos. */
  changelog(): ChangelogEntry[] {
    return parseChangelog(bundledChangelog)
  }

  /** Cherche une version plus récente de Browsy et de Chromium. Renvoie l'état obtenu (pour le menu, qui affiche un message). */
  async check(): Promise<UpdateState> {
    await Promise.all([this.checkBrowsy(), this.checkChromium()])
    return this.state
  }

  /**
   * Chromium embarqué face aux releases stables d'Electron : une release qui embarque un Chromium plus récent
   * signifie des correctifs (de sécurité notamment) que Browsy n'a pas encore.
   */
  async checkChromium(): Promise<ChromiumState> {
    const chromium = this.state.chromium
    if (chromium.checking) return chromium
    this.setChromium({ checking: true })
    try {
      const [releases, chromeStable] = await Promise.all([
        fetchJson<ElectronRelease[]>(ELECTRON_FEED, 'application/json'),
        fetchJson<{ versions?: { version: string }[] }>(CHROME_FEED, 'application/json')
          .then((r) => r.versions?.[0]?.version ?? null)
          .catch(() => chromium.chromeStable),
      ])
      if (!Array.isArray(releases)) throw new Error('liste des releases Electron illisible')
      const found = electronUpgrade(releases, chromium.current)
      const upgrade = found && { electron: found.version, chrome: found.chrome, date: found.date, pageUrl: `https://github.com/electron/electron/releases/tag/v${found.version}` }
      this.setChromium({
        checking: false,
        upgrade,
        chromeStable,
        checkedAt: Date.now(),
        error: null,
        // Une fois fermée, la pop-up ne revient que pour un Chromium plus récent.
        dismissed: upgrade !== null && upgrade.chrome === chromium.upgrade?.chrome ? chromium.dismissed : false,
      })
    } catch (error) {
      this.setChromium({ checking: false, error: `Vérification de Chromium impossible : ${message(error)}`, checkedAt: Date.now() })
    }
    return this.state.chromium
  }

  private async checkBrowsy(): Promise<UpdateState> {
    if (this.state.status === 'checking' || this.state.status === 'downloading' || this.state.status === 'installing') return this.state
    this.set({ status: 'checking', error: null })
    try {
      const release = await fetchJson<Release>(FEED)
      const version = release.tag_name.replace(/^v/, '')
      this.release = release
      if (compareVersions(version, this.state.current) <= 0) {
        this.set({ status: 'up-to-date', latest: null, checkedAt: Date.now() })
        return this.state
      }
      const notes = await this.notesFor(release, version)
      const known = this.state.latest?.version === version
      this.set({
        status: 'available',
        latest: { version, notes, pageUrl: release.html_url ?? releasePage(version) },
        checkedAt: Date.now(),
        // Une fois fermée, la pop-up ne revient que pour une version plus récente.
        dismissed: known ? this.state.dismissed : false,
      })
    } catch (error) {
      this.set({ status: this.state.latest ? 'available' : 'idle', error: `Vérification impossible : ${message(error)}`, checkedAt: Date.now() })
    }
    return this.state
  }

  /** Notes des versions entre l'installée et la dernière : CHANGELOG.md joint à la release, sinon le texte de la release. */
  private async notesFor(release: Release, version: string): Promise<ChangelogEntry[]> {
    const asset = release.assets.find((a) => a.name === 'CHANGELOG.md')
    if (asset) {
      try {
        const notes = notesBetween(parseChangelog(await fetchText(asset.browser_download_url)), this.state.current, version)
        if (notes.length) return notes
      } catch {
        /* notes de la release à la place */
      }
    }
    return parseChangelog(`## [${version}]\n\n${release.body ?? ''}`)
  }

  /** Ferme la pop-up affichée : celle de Browsy si elle est visible, sinon l'alerte Chromium. */
  dismiss(): void {
    if (updatePopupKind(this.state) === 'chromium') this.setChromium({ dismissed: true })
    else this.set({ dismissed: true })
  }

  /** Télécharge la nouvelle version, la vérifie, puis la met en place après la fermeture de Browsy et la relance. */
  async install(): Promise<void> {
    const release = this.release
    const target = this.state.installPath
    if (this.state.status !== 'available' || !release || !this.state.latest) return
    if (!target || this.state.cannotInstall) return this.set({ error: this.state.cannotInstall })
    const version = this.state.latest.version
    this.set({ status: 'downloading', progress: 0, error: null })
    let tmp: string | null = null
    try {
      const zip = release.assets.find((a) => a.name === ZIP_ASSET)
      const checksum = release.assets.find((a) => a.name === `${ZIP_ASSET}.sha256`)
      if (!zip) throw new Error(`${ZIP_ASSET} absent de la release ${version}`)
      if (!checksum) throw new Error(`empreinte SHA-256 absente de la release ${version}`)
      tmp = await mkdtemp(join(tmpdir(), 'browsy-update-'))
      const zipPath = join(tmp, ZIP_ASSET)
      const sha = await this.download(zip.browser_download_url, zipPath)
      const expected = (await fetchText(checksum.browser_download_url)).trim().split(/\s+/)[0]?.toLowerCase()
      if (expected !== sha) throw new Error('empreinte SHA-256 différente de celle publiée')
      this.set({ status: 'installing', progress: 1 })
      const extracted = join(tmp, 'extrait')
      await run('/usr/bin/ditto', ['-x', '-k', zipPath, extracted])
      const fresh = join(extracted, 'Browsy.app')
      if (!existsSync(fresh)) throw new Error('Browsy.app introuvable dans le zip')
      const { stdout } = await run('/usr/libexec/PlistBuddy', ['-c', 'Print :CFBundleShortVersionString', join(fresh, 'Contents/Info.plist')])
      if (stdout.trim() !== version) throw new Error(`le zip contient la version ${stdout.trim()} au lieu de ${version}`)

      const script = join(tmp, 'remplacer.sh')
      await writeFile(script, SWAP_SCRIPT, { mode: 0o755 })
      const args = [String(process.pid), target, fresh, version, tmp]
      if (await writable(dirname(target))) {
        detached('/bin/sh', [script, 'all', ...args])
      } else {
        // /Applications sans droit d'écriture : le remplacement passe par le mot de passe administrateur.
        const command = `/bin/sh ${[script, 'swap', ...args].map(quote).join(' ')} >/dev/null 2>&1 &`
        try {
          await run('/usr/bin/osascript', ['-e', `do shell script ${appleScriptString(command)} with administrator privileges`])
        } catch {
          throw new Error(`droits administrateur refusés pour modifier ${dirname(target)}`)
        }
        detached('/bin/sh', [script, 'open', ...args])
      }
      tmp = null
      app.quit()
    } catch (error) {
      this.set({ status: 'available', progress: 0, error: `Mise à jour impossible : ${message(error)}` })
    } finally {
      if (tmp) void run('/bin/rm', ['-rf', tmp]).catch(() => {})
    }
  }

  /** Télécharge vers `path` en suivant la progression ; renvoie le SHA-256 du fichier. */
  private async download(url: string, path: string): Promise<string> {
    const response = await net.fetch(url, { headers: { 'User-Agent': 'Browsy-Updater' } })
    if (!response.ok || !response.body) throw new Error(`téléchargement refusé (HTTP ${response.status})`)
    const total = Number(response.headers.get('content-length')) || 0
    const hash = createHash('sha256')
    const file = createWriteStream(path)
    const reader = response.body.getReader()
    let received = 0
    try {
      for (;;) {
        const { done, value } = await reader.read()
        if (done) break
        hash.update(value)
        if (!file.write(value)) await once(file, 'drain')
        received += value.length
        if (total) this.progress(received / total)
      }
    } finally {
      file.end()
      await once(file, 'close')
    }
    return hash.digest('hex')
  }

  /** Progression envoyée par pas de 2 %, pour ne pas inonder l'interface. */
  private progress(value: number): void {
    if (value - this.lastProgressSent < 0.02 && value < 1) return
    this.lastProgressSent = value
    this.set({ progress: value })
  }

  setChromium(patch: Partial<ChromiumState>): void {
    Object.assign(this.state.chromium, patch)
    this.onChange()
  }

  private set(patch: Partial<UpdateState>): void {
    Object.assign(this.state, patch)
    if (patch.progress === 0) this.lastProgressSent = 0
    this.onChange()
  }
}

function releasePage(version: string): string {
  return `https://github.com/${REPO}/releases/tag/v${version}`
}

async function fetchJson<T>(url: string, accept = 'application/vnd.github+json'): Promise<T> {
  return JSON.parse(await fetchText(url, accept)) as T
}

async function fetchText(url: string, accept = '*/*'): Promise<string> {
  if (url.startsWith('file://')) return readFile(new URL(url), 'utf8')
  const response = await net.fetch(url, { headers: { Accept: accept, 'User-Agent': 'Browsy-Updater' }, cache: 'no-store' })
  if (!response.ok) throw new Error(`HTTP ${response.status} sur ${basename(new URL(url).pathname)}`)
  return response.text()
}

async function writable(dir: string): Promise<boolean> {
  try {
    await access(dir, constants.W_OK)
    return true
  } catch {
    return false
  }
}

function detached(command: string, args: string[]): void {
  spawn(command, args, { detached: true, stdio: 'ignore' }).unref()
}

function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}
