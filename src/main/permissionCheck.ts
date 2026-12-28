export type Decision = 'allow' | 'deny'

/** Schéma d'un lien externe (« zoommtg » pour zoommtg://…), ou null s'il est illisible. */
export function schemeOf(url: string | undefined): string | null {
  return /^([a-z][a-z0-9+.-]*):/i.exec(url ?? '')?.[1].toLowerCase() ?? null
}

/**
 * Clé d'une décision : « origine|permission[:précision] ». La précision limite l'accord à ce qui a été
 * demandé : les médias (« audio+video »), ou le type de lien pour l'ouverture d'une application externe.
 */
export function permissionKey(origin: string, permission: string, details: { mediaTypes?: string[]; externalURL?: string }): string {
  const scope = permission === 'openExternal' ? schemeOf(details.externalURL) : [...(details.mediaTypes ?? [])].sort().join('+')
  return `${origin}|${permission}${scope ? `:${scope}` : ''}`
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
  decisions: Record<string, Decision>,
  origin: string,
  permission: string,
  mediaType?: string,
): boolean {
  const prefix = `${origin}|${permission}`
  const matching = Object.entries(decisions).filter(([key]) => {
    if (key !== prefix && !key.startsWith(`${prefix}:`)) return false
    if (permission !== 'media' || !mediaType || mediaType === 'unknown') return true
    const types = key.slice(prefix.length + 1).split('+')
    return types.includes(mediaType)
  })
  if (matching.some(([, decision]) => decision === 'deny')) return false
  if (matching.some(([, decision]) => decision === 'allow')) return true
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
