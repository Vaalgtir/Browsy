import type { PermissionDecision as Decision, PermissionDecisions } from '../shared/sitePermissions'

export type { Decision }

/** Schéma d'un lien externe (« zoommtg » pour zoommtg://…), ou null s'il est illisible. */
export function schemeOf(url: string | undefined): string | null {
  return /^([a-z][a-z0-9+.-]*):/i.exec(url ?? '')?.[1].toLowerCase() ?? null
}

/**
 * Clés des décisions dont dépend une demande : « origine|permission[:précision] ». La précision limite
 * l'accord à ce qui a été demandé : un média (« audio », « video »), ou le type de lien pour l'ouverture
 * d'une application externe. Une demande de caméra et de micro dépend de deux décisions, réglables séparément.
 */
export function permissionKeys(origin: string, permission: string, details: { mediaTypes?: string[]; externalURL?: string }): string[] {
  const base = `${origin}|${permission}`
  if (permission === 'openExternal') {
    const scheme = schemeOf(details.externalURL)
    return [scheme ? `${base}:${scheme}` : base]
  }
  const types = [...new Set(details.mediaTypes ?? [])].sort()
  return types.length ? types.map((type) => `${base}:${type}`) : [base]
}

/**
 * Réponse déjà connue à une demande : un seul refus suffit à refuser ; sinon null tant qu'il manque une décision.
 * « withhold » : ne pas répondre du tout au site.
 */
export function decisionFor(decisions: PermissionDecisions, keys: string[]): Decision | null {
  if (keys.some((key) => decisions[key] === 'deny')) return 'deny'
  if (keys.some((key) => decisions[key] === 'withhold')) return 'withhold'
  return keys.every((key) => decisions[key] === 'allow') ? 'allow' : null
}

/** Anciennes décisions « caméra et micro » d'un seul tenant : une par média, sans écraser une décision plus précise. */
export function splitMediaDecisions(decisions: PermissionDecisions): PermissionDecisions {
  const result = { ...decisions }
  for (const [key, decision] of Object.entries(decisions)) {
    const match = /^(.*\|media:)(.+\+.+)$/.exec(key)
    if (!match) continue
    delete result[key]
    for (const type of match[2].split('+')) result[match[1] + type] ??= decision
  }
  return result
}

/** Accord d'avant la version par type de lien : il valait pour toutes les applications, on ne le reprend pas. */
export function isUnscopedExternal(key: string): boolean {
  return key.endsWith('|openExternal')
}

/**
 * Permissions que Chromium fait toujours passer par une vraie demande (getUserMedia,
 * getCurrentPosition, clipboard.readText…) : c'est là que Browsy affiche son pop-up.
 */
const ASKED_ON_USE = new Set(['media', 'geolocation', 'clipboard-read', 'midi', 'midiSysex'])

/**
 * Réponse aux vérifications silencieuses (navigator.permissions.query, enumerateDevices…).
 * Electron n'a pas d'état « à demander » : refuser une permission pas encore décidée fait
 * croire au site qu'elle est bloquée, et il ne la demande jamais (la visio affiche
 * « caméra bloquée » sans pop-up). Seul un refus mémorisé répond donc « non ».
 */
export function checkPermission(
  decisions: PermissionDecisions,
  origin: string,
  permission: string,
  mediaType?: string,
): boolean {
  const prefix = `${origin}|${permission}`
  const matching = Object.entries(decisions).filter(([key]) => {
    if (key !== prefix && !key.startsWith(`${prefix}:`)) return false
    return permission !== 'media' || key === `${prefix}:${mediaType}`
  })
  // Média non précisé : un refus de la caméra seule ne doit pas bloquer le micro, la vraie demande tranchera.
  if (permission === 'media' && (!mediaType || mediaType === 'unknown')) {
    const denied = (type: string) => decisions[`${prefix}:${type}`] === 'deny'
    return decisions[prefix] !== 'deny' && !(denied('audio') && denied('video'))
  }
  if (matching.some(([, decision]) => decision === 'deny')) return false
  // « withhold » compris : le site doit se croire autorisé.
  if (matching.some(([, decision]) => decision !== 'deny')) return true
  return ASKED_ON_USE.has(permission)
}

/** Autorisation macOS de localisation (module natif native/location). */
export interface NativeLocation {
  status(): 'allowed' | 'denied' | 'undetermined'
  request(): void
}

/**
 * Le site a l'accord de l'utilisateur : Browsy a-t-il celui de macOS ? Jamais demandé, on affiche la
 * demande du système et Chromium démarre dès la réponse. Refusé, on refuse aussi au site : il reçoit
 * une erreur tout de suite au lieu d'attendre une position qui ne viendra pas.
 */
export function ensureSystemLocation(native: NativeLocation | null): boolean {
  const status = native?.status()
  if (status === 'undetermined') native?.request()
  return status !== 'denied'
}
