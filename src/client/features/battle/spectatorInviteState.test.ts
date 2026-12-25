import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { EMPTY_ONBOARDING_PROGRESS, type OnboardingProgress } from '../../../core/onboarding'
import { spectatorInviteOffer } from './spectatorInviteState'

const progress = (...completedTasks: OnboardingProgress['completedTasks']): OnboardingProgress => ({
  ...EMPTY_ONBOARDING_PROGRESS,
  completedTasks,
})
const account = { id: 'viewer' }

describe('spectator invite offer', () => {
  it.each([
    { viewer: 'a signed-out viewer', seated: false, me: null, done: undefined, offer: 'roster' },
    { viewer: 'a seated player', seated: true, me: null, done: undefined, offer: null },
    { viewer: 'a viewer whose account is loading', seated: false, me: undefined, done: undefined, offer: null },
    { viewer: 'a signed-in viewer whose progress is loading', seated: false, me: account, done: undefined, offer: null },
    { viewer: 'an account without a roster', seated: false, me: account, done: progress(), offer: 'roster' },
    { viewer: 'an account with a roster', seated: false, me: account, done: progress('roster'), offer: 'battle' },
    { viewer: 'an account that has played a battle', seated: false, me: account, done: progress('roster', 'battle'), offer: null },
  ])('offers $viewer: $offer', ({ seated, me, done, offer }) => {
    expect(spectatorInviteOffer({ seated, me, progress: done })).toBe(offer)
  })
})

describe('spectator invite suppression', () => {
  // The module keeps a dismissal for the open page, so each case starts from a fresh one.
  const load = () => import('./spectatorInviteState')
  beforeEach(() => {
    vi.resetModules()
  })
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  function stubStorage(stored: Record<string, string> = {}) {
    vi.stubGlobal('window', new EventTarget())
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => stored[key] ?? null,
      setItem: (key: string, value: string) => {
        stored[key] = value
      },
    })
    return stored
  }

  it('shows the invite in a browser that has not dismissed it', async () => {
    stubStorage()
    expect((await load()).spectatorInviteSuppressed()).toBe(false)
  })

  it('hides the invite in a browser that dismissed it earlier', async () => {
    stubStorage({ 'praetorium-spectator-invite-dismissed': 'true' })
    expect((await load()).spectatorInviteSuppressed()).toBe(true)
  })

  it('remembers a dismissal for later visits', async () => {
    const stored = stubStorage()
    ;(await load()).dismissSpectatorInvite()
    expect(stored['praetorium-spectator-invite-dismissed']).toBe('true')
  })

  it('hides the invite inside the native application', async () => {
    stubStorage()
    vi.stubGlobal('window', Object.assign(new EventTarget(), { PraetoriumNative: { bridgeVersion: 3 } }))
    expect((await load()).spectatorInviteSuppressed()).toBe(true)
  })

  it('keeps the invite shown when browser storage cannot be read', async () => {
    vi.stubGlobal('window', new EventTarget())
    vi.stubGlobal('localStorage', {
      getItem: () => {
        throw new Error('blocked')
      },
    })
    expect((await load()).spectatorInviteSuppressed()).toBe(false)
  })

  it('keeps a dismissal for the open page when browser storage refuses it', async () => {
    vi.stubGlobal('window', new EventTarget())
    vi.stubGlobal('localStorage', {
      getItem: () => null,
      setItem: () => {
        throw new Error('full')
      },
    })
    const invite = await load()
    invite.dismissSpectatorInvite()
    expect(invite.spectatorInviteSuppressed()).toBe(true)
  })
})
