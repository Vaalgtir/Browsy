import { describe, expect, it } from 'vitest'
import { closesBeforeTab, focusTargetOf } from '../src/shared/windowFocus'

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

describe('closesBeforeTab', () => {
  it('ferme ce qui recouvre la page avant l’onglet', () => {
    for (const kind of ['command-bar', 'peek', 'dialog', 'site-controls', 'theme-editor', 'tab-switcher'] as const) expect(closesBeforeTab(kind)).toBe(true)
  })
  it('ferme l’onglet quand rien ne le recouvre', () => {
    for (const kind of ['hidden', 'find', 'permission'] as const) expect(closesBeforeTab(kind)).toBe(false)
  })
})
