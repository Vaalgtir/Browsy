import { describe, expect, it } from 'vitest'
import { canWriteClipboard, extensionIdOf } from '../src/shared/extensionClipboard'

const id = 'hdokiejnpimakedhajhdlcegeplioahd'

describe('extensionIdOf', () => {
  it('lit l’identifiant d’une page d’extension', () => {
    expect(extensionIdOf(`chrome-extension://${id}/offscreen.html`)).toBe(id)
  })

  it('refuse les pages web, même si leur adresse contient celle d’une extension', () => {
    expect(extensionIdOf(`https://example.com/?u=chrome-extension://${id}/`)).toBeNull()
    expect(extensionIdOf(undefined)).toBeNull()
  })
})

describe('canWriteClipboard', () => {
  it('accepte la permission déclarée, obligatoire ou facultative', () => {
    expect(canWriteClipboard({ permissions: ['clipboardWrite'] })).toBe(true)
    expect(canWriteClipboard({ permissions: ['tabs'], optional_permissions: ['clipboardWrite'] })).toBe(true)
  })

  it('refuse une extension qui ne la demande pas', () => {
    expect(canWriteClipboard({ permissions: ['clipboardRead'] })).toBe(false)
    expect(canWriteClipboard(undefined)).toBe(false)
  })
})
