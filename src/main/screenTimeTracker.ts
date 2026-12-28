import { powerMonitor, type WebContents } from 'electron'
import { IDLE_AFTER_S, classify, trackedHost, type UsageKind } from '../shared/screenTime'
import type { ScreenTime } from './ScreenTime'

/** Page chargée dans une fenêtre, telle que vue au moment du relevé. */
export interface TrackedPage {
  wc: WebContents
  /** Affichée dans une fenêtre visible (sinon, seul le Picture-in-Picture compte). */
  shown: boolean
  /** Page active de la fenêtre au premier plan. */
  focused: boolean
  favicon?: string
}

const TICK_MS = 5000
/** Au-delà, le Mac était en veille ou figé : ce temps n'a pas été passé devant la page. */
const MAX_ELAPSED_MS = 2 * TICK_MS
/** Une page bloquée ne doit pas retenir le relevé des autres. */
const PROBE_TIMEOUT_MS = 1000

/**
 * Script de page : une vidéo est-elle regardée ? En Picture-in-Picture, ou en lecture et visible à l'écran.
 * Les petites vidéos et les boucles muettes (décor, GIF) ne comptent pas.
 */
const watchingVideo = (shown: boolean) => `[...document.querySelectorAll('video')].some((v) => {
  if (v.paused || v.ended || v.readyState < 3) return false
  if (document.pictureInPictureElement === v) return true
  if (!${shown} || document.visibilityState !== 'visible' || (v.muted && v.loop)) return false
  const r = v.getBoundingClientRect()
  return r.width >= 160 && r.height >= 90 && r.bottom > 0 && r.right > 0 && r.top < innerHeight && r.left < innerWidth
})`

/** Cherche une vidéo regardée dans la page et ses cadres (lecteurs intégrés). */
async function hasWatchedVideo({ wc, shown }: TrackedPage): Promise<boolean> {
  if (wc.isDestroyed() || wc.isCrashed()) return false
  const script = watchingVideo(shown)
  let timer: NodeJS.Timeout | undefined
  const timeout = new Promise<false>((resolve) => {
    timer = setTimeout(() => resolve(false), PROBE_TIMEOUT_MS)
  })
  const probes = wc.mainFrame.framesInSubtree.map(async (frame) => {
    try {
      return (await frame.executeJavaScript(script)) === true
    } catch {
      return false // Cadre fermé entre-temps, ou page qui refuse le script.
    }
  })
  // Dès qu'un cadre répond oui, inutile d'attendre les autres.
  const found = new Promise<boolean>((resolve) => {
    for (const probe of probes) void probe.then((yes) => yes && resolve(true))
    void Promise.all(probes).then(() => resolve(false))
  })
  try {
    return await Promise.race([found, timeout])
  } finally {
    clearTimeout(timer)
  }
}

/** Relève toutes les 5 secondes les sites utilisés, puis signale le relevé (limites à vérifier). */
export class ScreenTimeTracker {
  private timer: NodeJS.Timeout | null = null
  private last = Date.now()
  private busy = false
  private away = false

  constructor(
    private readonly screenTime: ScreenTime,
    private readonly pages: () => TrackedPage[],
    private readonly onTick: () => void,
  ) {}

  start(): void {
    if (this.timer) return
    for (const event of ['lock-screen', 'suspend'] as const) powerMonitor.on(event as 'suspend', () => (this.away = true))
    for (const event of ['unlock-screen', 'resume'] as const) powerMonitor.on(event as 'resume', () => (this.away = false))
    this.last = Date.now()
    this.timer = setInterval(() => void this.tick(), TICK_MS)
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer)
    this.timer = null
  }

  private async tick(): Promise<void> {
    if (this.busy) return
    this.busy = true
    try {
      const now = Date.now()
      const elapsed = Math.min(now - this.last, MAX_ELAPSED_MS)
      this.last = now
      if (!this.away) await this.sample(elapsed)
      if (this.timer) this.onTick()
    } catch (error) {
      console.error('[screen-time] relevé manqué', error)
    } finally {
      this.busy = false
    }
  }

  private async sample(elapsed: number): Promise<void> {
    const idleSeconds = powerMonitor.getSystemIdleTime()
    // Un site ouvert dans deux fenêtres ne compte qu'une fois, et « actif » l'emporte.
    const kinds = new Map<string, UsageKind>()
    await Promise.all(
      this.pages().map(async (page) => {
        const url = page.wc.getURL()
        const host = trackedHost(url)
        if (!host || this.screenTime.blockFor(url)) return
        // Saisie récente dans la page : déjà active, pas besoin de chercher une vidéo.
        const inUse = page.focused && idleSeconds < IDLE_AFTER_S
        const kind = classify({ focused: page.focused, idleSeconds, video: !inUse && (await hasWatchedVideo(page)) })
        if (!kind) return
        if (kinds.get(host) !== 'active') kinds.set(host, kind)
        this.screenTime.setFavicon(host, page.favicon)
      }),
    )
    for (const [host, kind] of kinds) this.screenTime.record(host, kind, elapsed)
  }
}
