import { describe, expect, it } from 'vitest'
import { isLinkClick, isSignInUrl, startUrlOf } from '../src/shared/links'
import { createInitialState, createSpace, spaceForProfile } from '../src/shared/model'

const PORTAL = 'https://portal.azure.com/#home'
const LOGIN = 'https://login.microsoftonline.com/common/oauth2/v2.0/authorize?nonce=1'

describe('liens cliqués et redirections', () => {
  it('une redirection sans clic (rechargement) n’est pas un lien', () => {
    expect(isLinkClick(undefined, LOGIN)).toBe(false)
    expect(isLinkClick({ link: '', at: 1000 }, LOGIN, 1100)).toBe(false)
  })

  it('un clic sur un lien vers ce site en est un, tant qu’il est récent', () => {
    const click = { link: 'https://github.com/a', at: 1000 }
    expect(isLinkClick(click, 'https://github.com/b', 1100)).toBe(true)
    expect(isLinkClick(click, 'https://github.com/b', 9000)).toBe(false)
    expect(isLinkClick(click, LOGIN, 1100)).toBe(false)
  })

  it('reconnaît les pages de connexion, sous-domaines compris', () => {
    expect(isSignInUrl(LOGIN)).toBe(true)
    expect(isSignInUrl('https://contoso.b2clogin.com/x')).toBe(true)
    expect(isSignInUrl(PORTAL)).toBe(false)
    expect(isSignInUrl('https://notokta.com/')).toBe(false)
  })

  it('un onglet épinglé quitté sur une page de connexion repart de son origine', () => {
    expect(startUrlOf({ url: LOGIN, pinnedUrl: PORTAL })).toBe(PORTAL)
    expect(startUrlOf({ url: LOGIN })).toBe(LOGIN)
    expect(startUrlOf({ url: `${PORTAL}/x`, pinnedUrl: PORTAL })).toBe(`${PORTAL}/x`)
  })
})

describe('Space d’un nouvel onglet', () => {
  it('garde le Space demandé, même si un autre du même profil est avant lui', () => {
    const state = createInitialState()
    const profileId = state.spaces[0].profileId
    const second = createSpace(state, 'Travail', profileId)
    const other = createSpace(state, 'Client', 'autre')
    expect(spaceForProfile(state, profileId, [second.id])?.id).toBe(second.id)
    expect(spaceForProfile(state, profileId, [undefined, second.id])?.id).toBe(second.id)
    // Un Space d'un autre profil n'a pas la même session : on n'y range pas la page.
    expect(spaceForProfile(state, profileId, [other.id])?.id).toBe(state.spaces[0].id)
  })
})
