import type { DialogRequest, DialogSpec } from '../shared/ipc'

/** Boîtes de dialogue ouvertes, quelle que soit la fenêtre qui les affiche. */
const pending = new Map<number, { request: DialogRequest; settle: (index: number) => void }>()
let lastId = 0

/**
 * Affiche une boîte de dialogue de Browsy et attend le bouton choisi (son index).
 * `show` l'affiche ; `hide` la retire une fois la réponse donnée.
 */
export function openDialog(spec: DialogSpec, show: (request: DialogRequest) => void, hide: (id: number) => void): Promise<number> {
  const request = { ...spec, id: ++lastId }
  return new Promise((resolve) => {
    pending.set(request.id, {
      request,
      settle: (index) => {
        pending.delete(request.id)
        hide(request.id)
        resolve(index)
      },
    })
    show(request)
  })
}

/** Réponse venue de l'interface ; un index hors des boutons vaut « annuler ». */
export function answerDialog(id: number, index?: number): void {
  const entry = pending.get(id)
  if (!entry) return
  const valid = index !== undefined && Number.isInteger(index) && index >= 0 && index < entry.request.buttons.length
  entry.settle(valid ? index : entry.request.cancelIndex)
}
