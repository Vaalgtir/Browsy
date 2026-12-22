import { useEffect, useRef, useState } from 'react'
import type { DialogRequest } from '../../shared/ipc'
import { IconCheck, IconWarning } from './icons'
import { browsy } from './useBrowser'

const answer = (id: number, index: number) => void browsy().dispatch({ type: 'dialog.answer', id, index })

/**
 * Boîte de dialogue de Browsy (confirmation, message), au centre de la vue, à la place des dialogues de macOS.
 * Échap ou un clic à côté choisit le bouton d'annulation ; le focus va sur l'annulation quand une action est destructive.
 */
export function Dialog({ dialog }: { dialog: DialogRequest }) {
  const buttons = useRef<(HTMLButtonElement | null)[]>([])
  useEffect(() => {
    const destructive = dialog.buttons.some((b) => b.kind === 'danger')
    const primary = dialog.buttons.findIndex((b) => b.kind === 'primary')
    const focus = destructive || primary === -1 ? dialog.cancelIndex : primary
    buttons.current[focus]?.focus()
  }, [dialog])

  const cancel = () => answer(dialog.id, dialog.cancelIndex)
  return (
    <div className="scrim dialog-scrim" onMouseDown={(e) => e.target === e.currentTarget && cancel()}>
      <div
        className="dialog-card"
        role="alertdialog"
        aria-labelledby={`dialog-${dialog.id}-title`}
        aria-describedby={dialog.detail ? `dialog-${dialog.id}-detail` : undefined}
        onKeyDown={(e) => {
          if (e.key !== 'Escape') return
          e.preventDefault()
          cancel()
        }}
      >
        {dialog.icon && (
          <span className={`dialog-icon ${dialog.icon}`}>{dialog.icon === 'warning' ? <IconWarning /> : <IconCheck />}</span>
        )}
        <h2 id={`dialog-${dialog.id}-title`} className="dialog-title">
          {dialog.title}
        </h2>
        {dialog.detail && (
          <p id={`dialog-${dialog.id}-detail`} className="dialog-detail">
            {dialog.detail}
          </p>
        )}
        <div className="dialog-actions">
          {dialog.buttons.map((button, i) => (
            <button
              key={button.label}
              ref={(el) => {
                buttons.current[i] = el
              }}
              className={`dialog-button${button.kind ? ` ${button.kind}` : ''}`}
              onClick={() => answer(dialog.id, i)}
            >
              {button.label}
            </button>
          ))}
        </div>
      </div>
    </div>
  )
}

/** Boîte de dialogue envoyée à la fenêtre de réglages par le process main. */
export function WindowDialog() {
  const [dialog, setDialog] = useState<DialogRequest | null>(null)
  useEffect(() => browsy().onDialog(setDialog), [])
  return dialog ? <Dialog key={dialog.id} dialog={dialog} /> : null
}
