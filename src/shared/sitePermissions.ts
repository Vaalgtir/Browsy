/** Autorisations mémorisées par site : clés, libellés et listes affichées (contrôles du site, Réglages › Sites). */

/**
 * « withhold » (position seulement) : le site se croit autorisé, mais sa demande reste sans réponse.
 * Il n'a au mieux qu'une erreur « délai dépassé », s'il a lui-même fixé un délai.
 */
export type PermissionDecision = 'allow' | 'withhold' | 'deny'

/** Décisions mémorisées, par clé « origine|permission[:précision] ». */
export type PermissionDecisions = Record<string, PermissionDecision>

/** Pictogramme d'une autorisation. */
export type PermissionIcon = 'camera' | 'mic' | 'location' | 'notifications' | 'shield'

export interface SitePermission {
  key: string
  label: string
  icon: PermissionIcon
  /** null : le site doit demander. */
  decision: PermissionDecision | null
}

/** Autorisations toujours proposées, même si le site n'a encore rien demandé. */
const COMMON = ['media:video', 'media:audio', 'geolocation', 'notifications', 'clipboard-read']

const NAMES: Record<string, string> = {
  media: 'Caméra et micro',
  'media:video': 'Caméra',
  'media:audio': 'Micro',
  notifications: 'Notifications',
  geolocation: 'Position',
  'clipboard-read': 'Presse-papiers',
  midi: 'Appareils MIDI',
  midiSysex: 'Contrôle des appareils MIDI',
  openExternal: 'Applications externes',
  'idle-detection': 'Détection d’inactivité',
  'storage-access': 'Cookies intersites',
  'top-level-storage-access': 'Cookies intersites (page entière)',
}

const ICONS: Record<string, PermissionIcon> = {
  media: 'camera',
  'media:video': 'camera',
  'media:audio': 'mic',
  geolocation: 'location',
  notifications: 'notifications',
}

/** Libellés des choix proposés, dans l'ordre d'affichage (null : le site doit demander). */
const CHOICES: [PermissionDecision | null, string][] = [
  [null, 'Demander'],
  ['allow', 'Autoriser'],
  ['withhold', 'Autoriser sans transmettre'],
  ['deny', 'Bloquer'],
]

/** Choix possibles pour une autorisation : seule la position peut être autorisée sans être transmise. */
export function permissionChoices(key: string): [PermissionDecision | null, string][] {
  return CHOICES.filter(([decision]) => decision !== 'withhold' || nameOf(key) === 'geolocation')
}

/** Partie « permission[:précision] » d'une clé. */
const nameOf = (key: string) => key.slice(key.indexOf('|') + 1)

function labelOf(name: string): string {
  if (name.startsWith('openExternal:')) return `Applications externes (${name.slice('openExternal:'.length)}:)`
  return NAMES[name] ?? name
}

/** Autorisations d'un site : les courantes d'abord, puis les autres déjà décidées. */
export function sitePermissions(decisions: PermissionDecisions, origin: string): SitePermission[] {
  const names = new Set(COMMON)
  for (const key of Object.keys(decisions)) if (key.startsWith(`${origin}|`)) names.add(nameOf(key))
  return [...names].map((name) => {
    const key = `${origin}|${name}`
    return { key, label: labelOf(name), icon: ICONS[name] ?? 'shield', decision: decisions[key] ?? null }
  })
}

/** Nom affiché d'une origine : le « https:// » est sous-entendu, pas le « http:// ». */
export const originLabel = (origin: string) => origin.replace(/^https:\/\//, '')

/** Origines ayant au moins une décision mémorisée, par ordre alphabétique. */
export function decidedOrigins(decisions: PermissionDecisions): string[] {
  const origins = new Set(Object.keys(decisions).map((key) => key.slice(0, key.indexOf('|'))))
  const host = (origin: string) => origin.replace(/^https?:\/\//, '')
  return [...origins].sort((a, b) => host(a).localeCompare(host(b)))
}

/** Origine web d'une saisie (« exemple.com », adresse complète…), ou '' si elle n'en désigne pas. */
export function parseSiteOrigin(input: string): string {
  const text = input.trim()
  if (!text || /\s/.test(text)) return ''
  const local = /^(localhost|127\.0\.0\.1)(:|\/|$)/i.test(text)
  try {
    const url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(text) ? text : `${local ? 'http' : 'https'}://${text}`)
    if (!/^https?:$/.test(url.protocol)) return ''
    return url.hostname.includes('.') || url.hostname === 'localhost' ? url.origin : ''
  } catch {
    return ''
  }
}
