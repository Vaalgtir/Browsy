/** Complétion inline de la barre de commande : choisir le site à proposer d'après l'historique. */

export interface CompletionCandidate {
  /** Origine (`https://www.instagram.com`) pour un site, URL complète pour une page. */
  url: string
  visitCount: number
  lastVisitAt: number
  /** Site entier (agrégé par host) plutôt qu'une page précise. */
  isHost: boolean
}

export interface Completion {
  /** Texte complet à afficher dans le champ (le début est celui tapé, casse comprise). */
  text: string
  url: string
}

const DAY = 86_400_000
const PREFIX = /^(?:https?:\/\/)?(?:www\.)?/i

/** URL telle qu'on la tape : sans schéma, sans `www.`, sans `/` final. */
export function normalizeForMatch(url: string): string {
  return url.replace(PREFIX, '').replace(/\/$/, '')
}

/** Partie à comparer du texte tapé, et longueur du préfixe (schéma, `www.`) ignoré. */
export function stripTyped(typed: string): { rest: string; skipped: number } {
  const skipped = PREFIX.exec(typed)?.[0].length ?? 0
  return { rest: typed.slice(skipped), skipped }
}

/** Même pondération que la recherche dans l'historique : fréquence divisée par l'ancienneté en jours. */
export function frecency(c: Pick<CompletionCandidate, 'visitCount' | 'lastVisitAt'>, now: number): number {
  return c.visitCount / (1 + (now - c.lastVisitAt) / DAY)
}

/** Assez visité pour mériter une complétion : deux visites, ou une visite de la semaine. */
const isFrequent = (c: CompletionCandidate, now: number) => c.visitCount >= 2 || now - c.lastVisitAt < 7 * DAY

export function pickCompletion(typed: string, candidates: CompletionCandidate[], now = Date.now()): Completion | null {
  if (!typed || /\s/.test(typed)) return null
  const { rest, skipped } = stripTyped(typed)
  if (!rest) return null
  const lower = rest.toLowerCase()
  // Sans « / », on complète vers un site ; avec, vers une page de ce site.
  const wantPage = rest.includes('/')
  const best = candidates
    .filter((c) => c.isHost !== wantPage && isFrequent(c, now))
    .map((c) => ({ c, target: normalizeForMatch(c.url) }))
    .filter(({ target }) => target.length > rest.length && target.toLowerCase().startsWith(lower))
    .sort((a, b) => frecency(b.c, now) - frecency(a.c, now))[0]
  if (!best) return null
  return { text: typed.slice(0, skipped) + rest + best.target.slice(rest.length), url: best.c.url }
}
