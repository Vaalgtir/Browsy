import { hostOf } from './search'

/**
 * Pages de connexion : un site y envoie l'utilisateur puis le reprend. Le parcours doit rester dans l'onglet,
 * sinon le site attend indéfiniment (page blanche) pendant que la connexion s'ouvre ailleurs.
 */
const SIGN_IN_HOSTS = [
  'login.microsoftonline.com',
  'login.microsoftonline.us',
  'login.partner.microsoftonline.cn',
  'login.microsoft.com',
  'login.windows.net',
  'login.live.com',
  'b2clogin.com',
  'ciamlogin.com',
  'accounts.google.com',
  'appleid.apple.com',
  'okta.com',
  'auth0.com',
]

export function isSignInUrl(url: string): boolean {
  const host = hostOf(url)
  return SIGN_IN_HOSTS.some((h) => host === h || host.endsWith(`.${h}`))
}

/** Dernier clic dans une page, avec le lien survolé à cet instant (chaîne vide : aucun). */
export interface PageClick {
  link: string
  at: number
}

/** Au-delà, la navigation n'est plus la conséquence du clic. */
const CLICK_FRESH_MS = 2000

/**
 * Cette navigation vient-elle d'un clic sur un lien vers ce site ? Sinon c'est la page qui navigue
 * d'elle-même (rechargement, redirection, session expirée, formulaire).
 * On compare les hôtes : certains sites réécrivent l'adresse du lien au moment du clic.
 */
export function isLinkClick(click: PageClick | undefined, url: string, now = Date.now()): boolean {
  if (!click?.link || now - click.at > CLICK_FRESH_MS) return false
  const host = hostOf(url)
  return !!host && hostOf(click.link) === host
}

/**
 * Adresse à charger pour un onglet qui n'a pas encore de page. Un onglet épinglé quitté sur une page de connexion
 * repart de son adresse d'origine : ces pages sont à usage unique et restent blanches quand on les rouvre.
 */
export function startUrlOf(tab: { url: string; pinnedUrl?: string }): string {
  return tab.pinnedUrl && isSignInUrl(tab.url) ? tab.pinnedUrl : tab.url
}
