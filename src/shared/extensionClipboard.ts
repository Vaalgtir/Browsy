/** Copie demandée par une page d'extension (voir preload/compat.ts et main/extensionClipboard.ts). */
export const EXTENSION_COPY_CHANNEL = 'browsy:extension-copy'

interface ClipboardAccess {
  permissions?: string[]
  optional_permissions?: string[]
}

/** Identifiant de l'extension à qui appartient cette adresse, ou null. */
export function extensionIdOf(url: string | undefined): string | null {
  return /^chrome-extension:\/\/([a-p]{32})(?:\/|$)/.exec(url ?? '')?.[1] ?? null
}

/**
 * L'extension a-t-elle droit au presse-papiers en écriture ? Une permission facultative suffit :
 * Browsy accorde celles que l'extension demande, et cet accord n'est pas conservé d'un lancement à l'autre.
 */
export function canWriteClipboard(manifest: ClipboardAccess | undefined): boolean {
  return [...(manifest?.permissions ?? []), ...(manifest?.optional_permissions ?? [])].includes('clipboardWrite')
}
