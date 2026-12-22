/** Ce que Browsy lit du manifeste d'une extension pour annoncer ses accès. */
export interface ManifestAccess {
  permissions?: unknown
  host_permissions?: unknown
  content_scripts?: unknown
}

/** Permissions qui donnent accès à des données ou à des fonctions sensibles, comme les annonce Chrome. */
const SENSITIVE: Record<string, string> = {
  bookmarks: 'Lire et modifier les favoris',
  browsingData: 'Effacer les données de navigation',
  clipboardRead: 'Lire le presse-papiers',
  contentSettings: 'Modifier les réglages des sites',
  cookies: 'Lire et modifier les cookies des sites auxquels elle a accès',
  debugger: 'Contrôler les pages via le débogueur',
  declarativeNetRequest: 'Bloquer du contenu sur les pages',
  desktopCapture: "Capturer l'écran",
  downloads: 'Gérer les téléchargements',
  geolocation: 'Connaître votre position',
  history: "Lire et modifier l'historique",
  management: 'Gérer les autres extensions',
  nativeMessaging: 'Communiquer avec des applications du Mac',
  privacy: 'Modifier les réglages de confidentialité',
  proxy: 'Modifier la connexion réseau (proxy)',
  tabCapture: 'Capturer le contenu des onglets',
  tabs: "Voir l'adresse et le titre des onglets",
  webNavigation: "Suivre l'activité de navigation",
  webRequest: 'Observer les requêtes réseau des sites auxquels elle a accès',
}

const MAX_HOSTS = 4

const strings = (value: unknown): string[] => (Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string') : [])

const isHostPattern = (value: string) => value === '<all_urls>' || value.includes('://')

/** « *://*.exemple.com/* » → « exemple.com » ; null si le motif couvre tous les sites. */
function hostOfPattern(pattern: string): string | null {
  if (pattern === '<all_urls>') return null
  const host = pattern.replace(/^[^:]*:\/\//, '').split('/')[0].replace(/^\*\./, '')
  return host === '*' || host === '' ? null : host
}

/** Accès demandés par une extension, en phrases lisibles : d'abord les sites, puis les permissions sensibles. */
export function describeExtensionAccess(manifest: ManifestAccess): string[] {
  const permissions = strings(manifest.permissions)
  const scripts = Array.isArray(manifest.content_scripts) ? (manifest.content_scripts as ({ matches?: unknown } | null)[]) : []
  const patterns = [...strings(manifest.host_permissions), ...permissions.filter(isHostPattern), ...scripts.flatMap((s) => strings(s?.matches))]
  const hosts = [...new Set(patterns.map(hostOfPattern))]

  const lines: string[] = []
  if (hosts.includes(null)) lines.push('Lire et modifier vos données sur tous les sites')
  else if (hosts.length) {
    const more = hosts.length - MAX_HOSTS
    const listed = hosts.slice(0, MAX_HOSTS).join(', ')
    lines.push(`Lire et modifier vos données sur ${listed}${more > 0 ? ` et ${more} autre${more > 1 ? 's' : ''} site${more > 1 ? 's' : ''}` : ''}`)
  }
  for (const permission of new Set(permissions)) if (Object.hasOwn(SENSITIVE, permission)) lines.push(SENSITIVE[permission])
  return lines
}
