export type Decision = 'allow' | 'deny'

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
