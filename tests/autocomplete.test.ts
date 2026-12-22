import { describe, expect, it } from 'vitest'
import { type CompletionCandidate, normalizeForMatch, pickCompletion } from '../src/shared/autocomplete'

const NOW = Date.UTC(2026, 11, 22)
const DAY = 86_400_000
const site = (url: string, visitCount = 10, daysAgo = 1): CompletionCandidate => ({ url, visitCount, lastVisitAt: NOW - daysAgo * DAY, isHost: true })
const page = (url: string, visitCount = 10, daysAgo = 1): CompletionCandidate => ({ ...site(url, visitCount, daysAgo), isHost: false })

describe('normalizeForMatch', () => {
  it('retire le schéma, www. et le / final', () => {
    expect(normalizeForMatch('https://www.instagram.com/')).toBe('instagram.com')
    expect(normalizeForMatch('http://localhost:3000')).toBe('localhost:3000')
  })
})

describe('pickCompletion', () => {
  it('complète un préfixe vers le site', () => {
    expect(pickCompletion('in', [site('https://www.instagram.com')], NOW)).toEqual({ text: 'instagram.com', url: 'https://www.instagram.com' })
  })

  it('garde la casse et le préfixe tapés', () => {
    expect(pickCompletion('IN', [site('https://instagram.com')], NOW)?.text).toBe('INstagram.com')
    expect(pickCompletion('www.ins', [site('https://www.instagram.com')], NOW)?.text).toBe('www.instagram.com')
    expect(pickCompletion('https://in', [site('https://instagram.com')], NOW)?.text).toBe('https://instagram.com')
  })

  it('choisit le site le plus fréquenté', () => {
    const candidates = [site('https://indeed.com', 2, 30), site('https://instagram.com', 40, 1)]
    expect(pickCompletion('in', candidates, NOW)?.url).toBe('https://instagram.com')
  })

  it('ne complète pas une recherche avec des espaces', () => {
    expect(pickCompletion('in sta', [site('https://instagram.com')], NOW)).toBeNull()
  })

  it('ignore un site visité une seule fois il y a longtemps', () => {
    expect(pickCompletion('in', [site('https://instagram.com', 1, 60)], NOW)).toBeNull()
    expect(pickCompletion('in', [site('https://instagram.com', 1, 2)], NOW)).not.toBeNull()
  })

  it('ne propose rien quand le texte est déjà complet ou ne correspond pas', () => {
    expect(pickCompletion('instagram.com', [site('https://instagram.com')], NOW)).toBeNull()
    expect(pickCompletion('fa', [site('https://instagram.com')], NOW)).toBeNull()
  })

  it('préfère le site à une page, sauf si le texte contient un /', () => {
    const candidates = [page('https://github.com/vaalgtir/browsy', 50), site('https://github.com', 5)]
    expect(pickCompletion('git', candidates, NOW)?.url).toBe('https://github.com')
    expect(pickCompletion('github.com/vaa', candidates, NOW)).toEqual({ text: 'github.com/vaalgtir/browsy', url: 'https://github.com/vaalgtir/browsy' })
  })
})
