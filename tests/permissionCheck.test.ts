import { describe, expect, it, vi } from 'vitest'
import { checkPermission, decisionFor, ensureSystemLocation, isUnscopedExternal, permissionKeys, splitMediaDecisions } from '../src/main/permissionCheck'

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

describe('permissionKeys', () => {
  it('distingue les applications externes par type de lien', () => {
    const [zoom] = permissionKeys(site, 'openExternal', { externalURL: 'ZoomMtg://zoom.us/join?confno=1' })
    expect(zoom).toBe(`${site}|openExternal:zoommtg`)
    expect(permissionKeys(site, 'openExternal', { externalURL: 'slack://open' })).not.toContain(zoom)
    expect(isUnscopedExternal(zoom)).toBe(false)
  })

  it('signale un accord valable pour toutes les applications', () => {
    expect(isUnscopedExternal(permissionKeys(site, 'openExternal', {})[0])).toBe(true)
  })

  it('sépare la caméra du micro et garde le format des autres permissions', () => {
    expect(permissionKeys(site, 'media', { mediaTypes: ['video', 'audio'] })).toEqual([`${site}|media:audio`, `${site}|media:video`])
    expect(permissionKeys(site, 'notifications', {})).toEqual([`${site}|notifications`])
  })
})

describe('décisions caméra et micro', () => {
  const [audio, video] = permissionKeys(site, 'media', { mediaTypes: ['audio', 'video'] })

  it('redemande tant qu’il manque une décision, refuse dès qu’un média est bloqué', () => {
    expect(decisionFor({ [video]: 'allow' }, [audio, video])).toBeNull()
    expect(decisionFor({ [video]: 'allow', [audio]: 'allow' }, [audio, video])).toBe('allow')
    expect(decisionFor({ [video]: 'deny' }, [audio, video])).toBe('deny')
  })

  it('reprend un accord commun sans écraser une décision plus précise', () => {
    expect(splitMediaDecisions({ [`${site}|media:audio+video`]: 'allow', [video]: 'deny', [`${site}|geolocation`]: 'allow' })).toEqual({
      [audio]: 'allow',
      [video]: 'deny',
      [`${site}|geolocation`]: 'allow',
    })
  })

  it('ne bloque pas une vérification sans média précisé pour un seul refus', () => {
    expect(checkPermission({ [video]: 'deny' }, site, 'media', 'unknown')).toBe(true)
    expect(checkPermission({ [video]: 'deny', [audio]: 'deny' }, site, 'media', 'unknown')).toBe(false)
  })
})

describe('position autorisée sans être transmise', () => {
  const decisions = { [`${site}|geolocation`]: 'withhold' as const }

  it('laisse le site se croire autorisé, sans réponse à sa demande', () => {
    expect(checkPermission(decisions, site, 'geolocation')).toBe(true)
    expect(decisionFor(decisions, permissionKeys(site, 'geolocation', {}))).toBe('withhold')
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
