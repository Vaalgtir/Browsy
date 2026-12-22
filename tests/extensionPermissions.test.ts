import { describe, expect, it } from 'vitest'
import { describeExtensionAccess } from '../src/shared/extensionPermissions'

describe('describeExtensionAccess', () => {
  it('annonce l’accès à tous les sites, quelle que soit la façon de le demander', () => {
    const all = ['Lire et modifier vos données sur tous les sites']
    expect(describeExtensionAccess({ host_permissions: ['<all_urls>'] })).toEqual(all)
    expect(describeExtensionAccess({ host_permissions: ['https://exemple.com/*', '*://*/*'] })).toEqual(all)
    expect(describeExtensionAccess({ permissions: ['http://*/*'] })).toEqual(all)
    expect(describeExtensionAccess({ content_scripts: [{ matches: ['https://*/*'] }] })).toEqual(all)
  })

  it('liste les sites sans doublon et résume au-delà de quatre', () => {
    expect(describeExtensionAccess({ host_permissions: ['https://*.a.com/*', '*://a.com/*', 'https://b.com/x'] })).toEqual([
      'Lire et modifier vos données sur a.com, b.com',
    ])
    const many = ['a', 'b', 'c', 'd', 'e', 'f'].map((h) => `https://${h}.com/*`)
    expect(describeExtensionAccess({ host_permissions: many })).toEqual(['Lire et modifier vos données sur a.com, b.com, c.com, d.com et 2 autres sites'])
  })

  it('décrit les permissions sensibles et ignore les autres', () => {
    expect(describeExtensionAccess({ permissions: ['storage', 'cookies', 'constructor'] })).toEqual([
      'Lire et modifier les cookies des sites auxquels elle a accès',
    ])
  })

  it('supporte un manifeste vide ou malformé', () => {
    expect(describeExtensionAccess({})).toEqual([])
    expect(describeExtensionAccess({ permissions: 'tabs', host_permissions: [1], content_scripts: [null] })).toEqual([])
  })
})
