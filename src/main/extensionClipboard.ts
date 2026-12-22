import { clipboard, ipcMain, type IpcMainEvent } from 'electron'
import { EXTENSION_COPY_CHANNEL, canWriteClipboard, extensionIdOf } from '../shared/extensionClipboard'

/** Copie pour le compte d'une extension, quand Electron la refuse faute de geste (voir preload/compat.ts). */
async function copyForExtension(event: IpcMainEvent, text: unknown): Promise<boolean> {
  const id = extensionIdOf(event.senderFrame?.url)
  if (!id || typeof text !== 'string') return false
  if (!canWriteClipboard(event.sender.session.extensions.getExtension(id)?.manifest)) return false
  await clipboard.writeText(text)
  return true
}

export function registerExtensionClipboard(): void {
  ipcMain.on(EXTENSION_COPY_CHANNEL, (event, text: unknown) => {
    // La page attend la réponse (sendSync) : toujours lui en donner une.
    copyForExtension(event, text)
      .catch(() => false)
      .then((copied) => {
        event.returnValue = copied
      })
  })
}
