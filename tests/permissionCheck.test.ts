import { describe, expect, it } from 'vitest'
import { checkPermission } from '../src/main/permissionCheck'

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
