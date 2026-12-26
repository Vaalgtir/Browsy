import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { BrowserWindow, app, dialog, systemPreferences, type Session, type WebContents } from 'electron'
import type { PermissionIcon } from '../shared/ipc'
import { loadNativeModule } from './nativeModule'
import {
  checkPermission,
  ensureSystemLocation,
  isUnscopedExternal,
  permissionKey,
  schemeOf,
  type Decision,
  type NativeLocation,
} from './permissionCheck'

/**
 * Electron accorde par défaut toutes les permissions aux sites. On fait comme Chrome :
 * on demande pour les permissions sensibles, et on mémorise la réponse par origine.
 */

export interface StoredPermission {
  key: string
  label: string
  decision: Decision
}

/** Permissions accordées sans demander (comme Chrome). */
const ALWAYS_ALLOWED = new Set(['clipboard-sanitized-write', 'fullscreen', 'pointerLock', 'keyboardLock', 'window-management'])

const LABELS: Record<string, string> = {
  notifications: 'afficher des notifications',
  geolocation: 'connaître votre position',
  media: 'utiliser votre caméra et votre micro',
  'clipboard-read': 'lire le presse-papiers',
  midi: 'accéder à vos appareils MIDI',
  midiSysex: 'contrôler vos appareils MIDI',
  openExternal: 'ouvrir une application externe',
  'idle-detection': 'savoir quand vous êtes inactif',
  'storage-access': 'utiliser ses cookies sur ce site',
  'top-level-storage-access': 'utiliser ses cookies sur ce site',
}

const decisionsFile = () => join(app.getPath('userData'), 'permissions.json')
let decisions: Record<string, Decision> | null = null

function load(): Record<string, Decision> {
  if (!decisions) {
    try {
      decisions = existsSync(decisionsFile()) ? JSON.parse(readFileSync(decisionsFile(), 'utf8')) : {}
    } catch {
      decisions = {}
    }
    for (const key of Object.keys(decisions!)) if (isUnscopedExternal(key)) delete decisions![key]
  }
  return decisions!
}

function remember(key: string, decision: Decision | null): void {
  if (decision) load()[key] = decision
  else delete load()[key]
  writeFileSync(decisionsFile(), JSON.stringify(decisions, null, 2))
}

/** Libellé lisible d'une clé « origine|permission[:médias] ». */
function labelOf(key: string): string {
  const [, rest = ''] = key.split('|')
  const [permission, scope] = rest.split(':')
  if (permission === 'media') {
    const types = scope?.split('+') ?? []
    if (types.includes('video') && types.includes('audio')) return 'Caméra et micro'
    if (types.includes('video')) return 'Caméra'
    if (types.includes('audio')) return 'Micro'
  }
  if (permission === 'openExternal' && scope) return `Applications externes (${scope}:)`
  const names: Record<string, string> = {
    notifications: 'Notifications',
    geolocation: 'Position',
    'clipboard-read': 'Presse-papiers',
    midi: 'Appareils MIDI',
    midiSysex: 'Appareils MIDI',
    openExternal: 'Applications externes',
    'idle-detection': "Détection d'inactivité",
    'storage-access': 'Cookies intersites',
    'top-level-storage-access': 'Cookies intersites',
  }
  return names[permission] ?? permission
}

/** Décisions mémorisées pour une origine (menu « Contrôles du site »). */
export function permissionsFor(origin: string): StoredPermission[] {
  return Object.entries(load())
    .filter(([key]) => key.startsWith(`${origin}|`))
    .map(([key, decision]) => ({ key, label: labelOf(key), decision }))
}

/** Modifie (ou oublie, avec null) une décision mémorisée. */
export function setPermission(key: string, decision: Decision | null): void {
  remember(key, decision)
}

function originOf(url: string): string {
  try {
    return new URL(url).origin
  } catch {
    return url
  }
}

function mediaLabel(mediaTypes: string[] | undefined): string {
  const video = mediaTypes?.includes('video')
  const audio = mediaTypes?.includes('audio')
  if (video && audio) return 'utiliser votre caméra et votre micro'
  if (video) return 'utiliser votre caméra'
  if (audio) return 'utiliser votre micro'
  return LABELS.media
}

/** Nomme l'application qui s'ouvrirait, pour que l'accord porte sur elle et pas sur n'importe quelle autre. */
function externalLabel(url: string | undefined): string {
  const scheme = schemeOf(url)
  if (!url || !scheme) return LABELS.openExternal
  const name = app.getApplicationNameForProtocol(url)
  return name ? `ouvrir ${name} (liens « ${scheme}: »)` : `ouvrir une application externe (liens « ${scheme}: »)`
}

/** Demande affichée à l'utilisateur. */
export interface PermissionPrompt {
  host: string
  /** Fin de phrase : « {host} souhaite {label} ». */
  label: string
  icon: PermissionIcon
}

export interface PermissionAnswer {
  decision: Decision
  rememberIt: boolean
}

/**
 * Affiche la demande dans la fenêtre qui porte l'onglet (pop-up intégré sous la barre d'adresse).
 * Renvoie null si aucune fenêtre de Browsy n'affiche cette page : on retombe alors sur le dialogue système.
 */
type Prompter = (wc: WebContents, prompt: PermissionPrompt) => Promise<PermissionAnswer> | null
let prompter: Prompter | null = null

export function setPermissionPrompter(fn: Prompter): void {
  prompter = fn
}

/** Demandes en cours, par page et permission : un site qui redemande avant la réponse n'ouvre pas un second pop-up. */
const inflight = new Map<string, Promise<PermissionAnswer>>()

function ask(wc: WebContents, key: string, prompt: PermissionPrompt): Promise<PermissionAnswer> {
  const id = `${wc.id}|${key}`
  const pending = inflight.get(id)
  if (pending) return pending
  const answer = (prompter?.(wc, prompt) ?? askNatively(prompt)).finally(() => inflight.delete(id))
  inflight.set(id, answer)
  return answer
}

async function askNatively({ host, label }: PermissionPrompt): Promise<PermissionAnswer> {
  const parent = BrowserWindow.getFocusedWindow() ?? BrowserWindow.getAllWindows()[0]
  const options = {
    type: 'question' as const,
    message: `${host} souhaite ${label}`,
    buttons: ['Autoriser', 'Bloquer'],
    defaultId: 0,
    cancelId: 1,
    checkboxLabel: 'Mémoriser pour ce site',
    checkboxChecked: true,
  }
  const result = parent ? await dialog.showMessageBox(parent, options) : await dialog.showMessageBox(options)
  return { decision: result.response === 0 ? 'allow' : 'deny', rememberIt: result.checkboxChecked }
}

function iconOf(permission: string, mediaTypes: string[] | undefined): PermissionIcon {
  if (permission === 'media') return mediaTypes?.includes('video') ? 'camera' : 'mic'
  if (permission === 'geolocation') return 'location'
  if (permission === 'notifications') return 'notifications'
  return 'shield'
}

async function ensureSystemAccess(mediaTypes: string[] | undefined): Promise<boolean> {
  if (process.platform !== 'darwin') return true
  for (const type of mediaTypes ?? []) {
    const device = type === 'video' ? 'camera' : type === 'audio' ? 'microphone' : null
    if (device && !(await systemPreferences.askForMediaAccess(device))) return false
  }
  return true
}

/** Chargé à la première demande de position. */
let nativeLocation: NativeLocation | null | undefined

function systemLocation(): NativeLocation | null {
  if (nativeLocation === undefined) nativeLocation = loadNativeModule<NativeLocation>('location', 'location.node')
  return nativeLocation
}

export function installPermissionHandler(ses: Session): void {
  ses.setPermissionRequestHandler(async (wc, permission, callback, details) => {
    if (ALWAYS_ALLOWED.has(permission)) return callback(true)
    const url = details.requestingUrl || wc.getURL()
    // Les extensions ont déjà déclaré leurs permissions dans leur manifeste.
    if (url.startsWith('chrome-extension://')) return callback(true)

    const origin = originOf(url)
    const mediaTypes = 'mediaTypes' in details ? (details.mediaTypes as string[]) : undefined
    const externalURL = 'externalURL' in details ? details.externalURL : undefined
    const key = permissionKey(origin, permission, { mediaTypes, externalURL })
    const label =
      permission === 'media'
        ? mediaLabel(mediaTypes)
        : permission === 'openExternal'
          ? externalLabel(externalURL)
          : (LABELS[permission] ?? `utiliser « ${permission} »`)

    let decision = load()[key]
    if (!decision) {
      const host = origin.replace(/^https?:\/\//, '')
      const answer = await ask(wc, key, { host, label, icon: iconOf(permission, mediaTypes) })
      decision = answer.decision
      // Lien externe au type illisible : l'accord vaudrait pour toutes les applications, on ne le retient pas.
      if (answer.rememberIt && !isUnscopedExternal(key)) remember(key, decision)
    }
    if (decision === 'allow' && permission === 'media') return callback(await ensureSystemAccess(mediaTypes))
    if (decision === 'allow' && permission === 'geolocation') return callback(ensureSystemLocation(systemLocation()))
    callback(decision === 'allow')
  })

  // Vérifications synchrones (Notification.permission, navigator.permissions.query…).
  ses.setPermissionCheckHandler((_wc, permission, requestingOrigin, details) => {
    if (ALWAYS_ALLOWED.has(permission)) return true
    if (requestingOrigin.startsWith('chrome-extension://')) return true
    return checkPermission(load(), originOf(requestingOrigin), permission, details.mediaType)
  })

  // Partage d'écran (Google Meet…) : sélecteur système de macOS.
  ses.setDisplayMediaRequestHandler((_request, callback) => callback({}), { useSystemPicker: true })
}
