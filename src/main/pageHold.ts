import type { WebContents, WebContentsView } from 'electron'

/** Script de page : coupe les médias, sort du Picture-in-Picture et du plein écran. */
const QUIET = `(() => {
  for (const m of document.querySelectorAll('video, audio')) m.pause()
  if (document.pictureInPictureElement) document.exitPictureInPicture().catch(() => {})
  if (document.fullscreenElement) document.exitFullscreen().catch(() => {})
})()`

/** Pages retenues : l'état suit la page quand elle change de fenêtre (Peek ou mini-fenêtre → onglet). */
const held = new WeakMap<WebContents, { held: boolean; wasMuted: boolean }>()

function quiet(wc: WebContents): void {
  if (wc.isDestroyed()) return
  for (const frame of wc.mainFrame.framesInSubtree) {
    void (async () => frame.executeJavaScript(QUIET))().catch(() => {})
  }
}

/**
 * Limite de temps d'écran atteinte : la vue est masquée et rendue silencieuse, sans être déchargée.
 * L'interface dessine l'écran de blocage à sa place. Renvoie vrai si l'état a changé.
 */
export function holdPage(view: WebContentsView, hold: boolean): boolean {
  const wc = view.webContents
  let state = held.get(wc)
  if ((state?.held ?? false) === hold) return false
  if (!state) {
    const created = { held: false, wasMuted: false }
    state = created
    held.set(wc, created)
    // La page tente de relancer sa vidéo, ou une autre page du site démarre la sienne.
    wc.on('media-started-playing', () => created.held && quiet(wc))
  }
  state.held = hold
  view.setVisible(!hold)
  if (hold) {
    // Le son généré par la page (jeux) n'est pas un média : il ne se met pas en pause.
    state.wasMuted = wc.isAudioMuted()
    wc.setAudioMuted(true)
    quiet(wc)
  } else {
    wc.setAudioMuted(state.wasMuted)
  }
  return true
}

export function isHeld(wc: WebContents): boolean {
  return held.get(wc)?.held ?? false
}
