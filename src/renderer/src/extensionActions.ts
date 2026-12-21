import { useEffect, useState } from 'react'
import type { Rect } from '../../shared/layout'

/** API injectée par electron-chrome-extensions (preload de l'overlay). */
interface TabActionState {
  text?: string
  color?: string
  title?: string
  iconModified?: number
}
interface ActionState extends TabActionState {
  id: string
  tabs: Record<number, TabActionState>
}
interface BrowserActionsState {
  activeTabId?: number
  actions: ActionState[]
}
interface BrowserActionApi {
  getState(partition: string): Promise<BrowserActionsState>
  activate(partition: string, details: Record<string, unknown>): Promise<void>
  addEventListener(name: 'update', listener: (state: BrowserActionsState) => void): void
  removeEventListener(name: 'update', listener: (state: BrowserActionsState) => void): void
  addObserver(partition: string): void
  removeObserver(partition: string): void
}

const api = () => (window as unknown as { browserAction?: BrowserActionApi }).browserAction

/** État affiché d'une extension pour l'onglet actif : titre, badge, icône. */
export interface ExtensionAction {
  title?: string
  badge?: { text: string; color: string }
  iconUrl: string
}

/** Boutons d'action des extensions d'une session, suivis en direct (badges, icônes propres à l'onglet). */
export function useExtensionActions(partition: string) {
  const [state, setState] = useState<BrowserActionsState>({ actions: [] })

  useEffect(() => {
    const browserAction = api()
    if (!browserAction) return
    browserAction.addEventListener('update', setState)
    browserAction.addObserver(partition)
    browserAction.getState(partition).then(setState).catch(() => {})
    return () => {
      browserAction.removeEventListener('update', setState)
      browserAction.removeObserver(partition)
    }
  }, [partition])

  const tabId = state.activeTabId ?? -1

  const actionOf = (id: string): ExtensionAction => {
    const action = state.actions.find((a) => a.id === id)
    const info = { ...action, ...(action?.tabs?.[tabId] ?? {}) }
    const params = new URLSearchParams({ tabId: String(tabId), partition })
    if (info.iconModified) params.append('t', String(info.iconModified))
    return {
      title: info.title,
      badge: info.text ? { text: info.text, color: info.color ?? '#d93025' } : undefined,
      iconUrl: `crx://extension-icon/${id}/32/2?${params}`,
    }
  }

  /**
   * Ouvre le popup de l'extension sous `anchor` (coordonnées de la fenêtre).
   * Aligné à gauche de l'ancre, il s'étend vers la droite, au-dessus de la page,
   * et non hors de la fenêtre comme avec l'alignement par défaut.
   */
  const activate = (extensionId: string, anchor: Rect) =>
    api()?.activate(partition, { eventType: 'click', extensionId, tabId, alignment: 'bottom right', anchorRect: anchor })

  return { actionOf, activate }
}
