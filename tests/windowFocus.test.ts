import { describe, expect, it } from 'vitest'
import { focusTargetOf } from '../src/shared/windowFocus'

describe('focusTargetOf', () => {
  it('rend le clavier à la page quand rien ne la recouvre', () => {
    expect(focusTargetOf('hidden', false)).toBe('page')
    expect(focusTargetOf('hidden', true)).toBe('page')
  })
  it('garde la recherche ou la page, selon la dernière utilisée', () => {
    expect(focusTargetOf('find', true)).toBe('overlay')
    expect(focusTargetOf('find', false)).toBe('page')
  })
  it('laisse le clavier à ce qui recouvre la page', () => {
    expect(focusTargetOf('dialog', false)).toBe('overlay')
    expect(focusTargetOf('peek', true)).toBe('peek')
  })
})
