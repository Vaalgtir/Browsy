import { describe, expect, it } from 'vitest'
import { decidedOrigins, parseSiteOrigin, permissionChoices, sitePermissions } from '../src/shared/sitePermissions'

const site = 'https://exemple.com'

describe('sitePermissions', () => {
  it('propose les autorisations courantes avant toute demande', () => {
    const list = sitePermissions({}, site)
    expect(list.map((p) => p.label)).toEqual(['Caméra', 'Micro', 'Position', 'Notifications', 'Presse-papiers'])
    expect(list.every((p) => p.decision === null)).toBe(true)
  })

  it('ajoute les autres décisions du site, sans celles d’un site voisin', () => {
    const list = sitePermissions({ [`${site}|openExternal:slack`]: 'allow', [`${site}|geolocation`]: 'deny', 'https://exemple.com:8443|midi': 'allow' }, site)
    expect(list).toHaveLength(6)
    expect(list.at(-1)).toMatchObject({ label: 'Applications externes (slack:)', decision: 'allow' })
    expect(list.find((p) => p.label === 'Position')?.decision).toBe('deny')
  })
})

describe('permissionChoices', () => {
  it('ne propose « sans transmettre » que pour la position', () => {
    expect(permissionChoices(`${site}|geolocation`).map(([decision]) => decision)).toEqual([null, 'allow', 'withhold', 'deny'])
    expect(permissionChoices(`${site}|media:video`).map(([decision]) => decision)).toEqual([null, 'allow', 'deny'])
  })
})

describe('decidedOrigins', () => {
  it('liste chaque site une fois, par ordre alphabétique', () => {
    expect(decidedOrigins({ 'https://b.fr|midi': 'allow', 'http://a.fr|midi': 'deny', 'https://b.fr|geolocation': 'deny' })).toEqual(['http://a.fr', 'https://b.fr'])
  })
})

describe('parseSiteOrigin', () => {
  it('accepte un domaine ou une adresse complète', () => {
    expect(parseSiteOrigin(' Exemple.com/page ')).toBe(site)
    expect(parseSiteOrigin('http://exemple.com:8080/a')).toBe('http://exemple.com:8080')
    expect(parseSiteOrigin('localhost:3000')).toBe('http://localhost:3000')
  })

  it('refuse ce qui n’est pas un site', () => {
    for (const input of ['', 'exemple', 'deux mots', 'file:///etc/hosts', 'chrome-extension://abc.d']) expect(parseSiteOrigin(input)).toBe('')
  })
})
