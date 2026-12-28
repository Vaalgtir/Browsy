import { describe, expect, it, vi } from 'vitest'
import { checkPermission, ensureSystemLocation, isUnscopedExternal, permissionKey } from '../src/main/permissionCheck'

const site = 'https://meet.example.com'

describe('checkPermission', () => {
  it('laisse le site demander caméra et micro tant que rien n’est décidé', () => {
    expect(checkPermission({}, site, 'media', 'video')).toBe(true)
    expect(checkPermission({}, site, 'geolocation')).toBe(true)
  })

  it('refuse les permissions qui s’accordent sans demande tant que rien n’est décidé', () => {
    expect(checkPermission({}, site, 'notifications')).toBe(false)
  })

  it('respecte un refus mémorisé, par type de média', () => {
    const decisions = { [`${site}|media:video`]: 'deny' as const }
    expect(checkPermission(decisions, site, 'media', 'video')).toBe(false)
    expect(checkPermission(decisions, site, 'media', 'audio')).toBe(true)
  })

  it('respecte une autorisation mémorisée', () => {
    const decisions = { [`${site}|notifications`]: 'allow' as const }
    expect(checkPermission(decisions, site, 'notifications')).toBe(true)
  })

  it('ne confond pas deux permissions au préfixe commun', () => {
    const decisions = { [`${site}|midiSysex`]: 'deny' as const }
    expect(checkPermission(decisions, site, 'midi')).toBe(true)
  })
})

describe('permissionKey', () => {
  it('distingue les applications externes par type de lien', () => {
    const zoom = permissionKey(site, 'openExternal', { externalURL: 'ZoomMtg://zoom.us/join?confno=1' })
    expect(zoom).toBe(`${site}|openExternal:zoommtg`)
    expect(permissionKey(site, 'openExternal', { externalURL: 'slack://open' })).not.toBe(zoom)
    expect(isUnscopedExternal(zoom)).toBe(false)
  })

  it('signale un accord valable pour toutes les applications', () => {
    expect(isUnscopedExternal(permissionKey(site, 'openExternal', {}))).toBe(true)
  })

  it('garde le format des autres permissions', () => {
    expect(permissionKey(site, 'media', { mediaTypes: ['video', 'audio'] })).toBe(`${site}|media:audio+video`)
    expect(permissionKey(site, 'notifications', {})).toBe(`${site}|notifications`)
  })
})

describe('ensureSystemLocation', () => {
  const native = (status: 'allowed' | 'denied' | 'undetermined') => ({ status: () => status, request: vi.fn() })

  it('demande l’accord de macOS la première fois, sans refuser au site', () => {
    const location = native('undetermined')
    expect(ensureSystemLocation(location)).toBe(true)
    expect(location.request).toHaveBeenCalledOnce()
  })

  it('refuse au site quand macOS refuse, sans redemander', () => {
    const location = native('denied')
    expect(ensureSystemLocation(location)).toBe(false)
    expect(location.request).not.toHaveBeenCalled()
  })

  it('ne redemande pas un accord déjà donné', () => {
    const location = native('allowed')
    expect(ensureSystemLocation(location)).toBe(true)
    expect(location.request).not.toHaveBeenCalled()
  })

  it('laisse passer sans module natif', () => {
    expect(ensureSystemLocation(null)).toBe(true)
  })
})
