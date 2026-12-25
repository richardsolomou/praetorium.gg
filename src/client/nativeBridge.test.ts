import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  requestNativeHaptic,
  requestNativeLocalState,
  requestNativePush,
  setNativeAccount,
  setNativeAccountMenuOpen,
  setNativeBattleActive,
  setNativeHistoryBack,
  setNativeNavigation,
  setNativeWatchBattle,
  shareLink,
} from './nativeBridge'
import { emptyLocalState, type LocalState } from '../contracts/localState'
import { NATIVE_EVENTS } from '../contracts/nativeBridge'

describe('native application actions', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('sends declared actions to a version 3 shell', async () => {
    const postMessage = vi.fn()
    vi.stubGlobal('window', {
      PraetoriumNative: {
        bridgeVersion: 3,
        capabilities: ['account', 'app-navigation', 'back-gesture', 'battle-active', 'haptic', 'share'],
      },
      ReactNativeWebView: { postMessage },
    })

    expect(setNativeBattleActive(true)).toBe(true)
    expect(setNativeAccount('Rogal Dorn', 'https://cdn.example/dorn.webp')).toBe(true)
    expect(setNativeAccountMenuOpen(true)).toBe(true)
    expect(setNativeNavigation('Roster', '/rosters', true)).toBe(true)
    expect(setNativeHistoryBack(true)).toBe(true)
    expect(requestNativeHaptic('success')).toBe(true)
    await expect(shareLink('https://praetorium.gg/battles/abc', 'Battle')).resolves.toBe('shared')
    expect(postMessage.mock.calls.map(([message]) => JSON.parse(message))).toEqual([
      { version: 3, type: 'native-battle-active', active: true },
      { version: 3, type: 'native-account', name: 'Rogal Dorn', image: 'https://cdn.example/dorn.webp' },
      { version: 3, type: 'native-account-menu', open: true },
      { version: 3, type: 'native-navigation', title: 'Roster', backUrl: '/rosters', preferHistory: true },
      { version: 3, type: 'native-back-gesture', enabled: true },
      { version: 3, type: 'native-haptic' },
      { version: 3, type: 'native-share', url: 'https://praetorium.gg/battles/abc', title: 'Battle' },
    ])
  })

  it('plays each feel on a shell that knows them', () => {
    const postMessage = vi.fn()
    vi.stubGlobal('window', {
      PraetoriumNative: { bridgeVersion: 3, capabilities: ['haptic', 'haptic-styles'] },
      ReactNativeWebView: { postMessage },
    })

    expect(requestNativeHaptic('selection')).toBe(true)
    expect(JSON.parse(postMessage.mock.calls[0]![0])).toEqual({ version: 3, type: 'native-haptic', haptic: 'selection' })
  })

  it('sends an older shell only the confirmations it already played', () => {
    const postMessage = vi.fn()
    vi.stubGlobal('window', { PraetoriumNative: { bridgeVersion: 3, capabilities: ['haptic'] }, ReactNativeWebView: { postMessage } })

    const sent = (['selection', 'light', 'success', 'warning'] as const).filter((haptic) => requestNativeHaptic(haptic))
    expect(sent).toEqual(['light', 'success'])
  })

  it('falls back to the clipboard outside a compatible shell', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    vi.stubGlobal('window', { navigator: { clipboard: { writeText } } })
    vi.stubGlobal('navigator', { clipboard: { writeText } })

    await expect(shareLink('https://praetorium.gg/rosters/abc')).resolves.toBe('copied')
    expect(writeText).toHaveBeenCalledWith('https://praetorium.gg/rosters/abc')
  })
})

describe('native push requests', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.useRealTimers()
  })

  /** A shell that answers each request by dispatching `reply(request)`, as the injected script does. */
  function shell(reply: (request: { id: string; prompt: boolean }) => unknown) {
    const events = new EventTarget()
    const postMessage = vi.fn((message: string) => {
      const request = JSON.parse(message) as { id: string; prompt: boolean }
      const detail = reply(request)
      if (detail) queueMicrotask(() => events.dispatchEvent(new CustomEvent(NATIVE_EVENTS.push, { detail })))
    })
    vi.stubGlobal('window', {
      PraetoriumNative: { bridgeVersion: 3, capabilities: ['notifications'] },
      ReactNativeWebView: { postMessage },
      addEventListener: events.addEventListener.bind(events),
      removeEventListener: events.removeEventListener.bind(events),
    })
    return postMessage
  }

  it('asks the shell without the system prompt unless told to prompt', async () => {
    const postMessage = shell(({ id }) => ({ id, status: 'undetermined' }))

    await requestNativePush(false)

    expect(JSON.parse(postMessage.mock.calls[0]![0])).toMatchObject({ version: 3, type: 'native-push', prompt: false })
  })

  it('resolves with the device token the shell answers with', async () => {
    shell(({ id }) => ({ id, status: 'granted', token: 'ExponentPushToken[device]', platform: 'ios' }))

    await expect(requestNativePush(true)).resolves.toEqual({ status: 'granted', token: 'ExponentPushToken[device]', platform: 'ios' })
  })

  it('ignores an answer to another request and gives up after the timeout', async () => {
    vi.useFakeTimers()
    shell(() => ({ id: 'someone-else', status: 'granted', token: 'ExponentPushToken[other]', platform: 'ios' }))

    const answer = requestNativePush(false, 1_000)
    await vi.advanceTimersByTimeAsync(1_000)

    await expect(answer).resolves.toBeNull()
  })

  it('answers nothing in a shell without the notifications capability', async () => {
    vi.stubGlobal('window', {
      PraetoriumNative: { bridgeVersion: 3, capabilities: ['share'] },
      ReactNativeWebView: { postMessage: vi.fn() },
    })

    await expect(requestNativePush(true)).resolves.toBeNull()
  })
})

describe('watch capability', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('leaves older shells usable without a watch module', () => {
    const postMessage = vi.fn()
    vi.stubGlobal('window', { PraetoriumNative: { bridgeVersion: 3, capabilities: [] }, ReactNativeWebView: { postMessage } })
    expect(setNativeWatchBattle(null)).toBe(false)
    expect(postMessage).not.toHaveBeenCalled()
  })

  it('sends a clear only to a shell that declares watch support', () => {
    const postMessage = vi.fn()
    vi.stubGlobal('window', { PraetoriumNative: { bridgeVersion: 3, capabilities: ['watch-battle'] }, ReactNativeWebView: { postMessage } })
    setNativeWatchBattle(null)
    expect(JSON.parse(postMessage.mock.calls[0]![0])).toEqual({ version: 3, type: 'native-watch-battle', snapshot: null })
  })
})

describe('work the shell keeps for this device', () => {
  afterEach(() => vi.unstubAllGlobals())
  const operation = {
    id: crypto.randomUUID(),
    resource: 'battle:one',
    kind: 'battleCommand',
    input: {},
    createdAt: 1,
    status: 'pending' as const,
  }
  const given: LocalState = {
    ...emptyLocalState('player'),
    revision: 4,
    sending: [{ holder: crypto.randomUUID(), operation, data: { log: [] } }],
    documents: { 'battle:one': { data: { log: [] }, serverVersion: 1 } },
  }
  const sent: Record<string, unknown>[] = []
  /** Asks a shell that answers every message with `held`, and calls it saved. */
  const asked = (held: { state: unknown } | { revision: number }, write = true) => {
    const page = Object.assign(new EventTarget(), {
      PraetoriumNative: { bridgeVersion: 3, capabilities: ['local-state'] },
      ReactNativeWebView: {
        postMessage: (message: string) => {
          const { id, ...request } = JSON.parse(message) as { id: string }
          sent.push(request)
          const detail = { id, epoch: 'epoch', ...held, saved: true }
          queueMicrotask(() => page.dispatchEvent(new CustomEvent(NATIVE_EVENTS.localState, { detail })))
        },
      },
    })
    vi.stubGlobal('window', page)
    return requestNativeLocalState('player', write ? { state: given, epoch: 'epoch', expectedRevision: 3 } : undefined)
  }

  it('says what an older shell dropped of a save, rather than what it was given', async () => {
    const { sending: _dropped, ...kept } = given
    expect((await asked({ state: kept })).state).not.toHaveProperty('sending')
  })

  it('keeps what it gave when the shell answers a save with its revision alone', async () => {
    expect(await asked({ revision: 4 })).toEqual({ epoch: 'epoch', state: given, saved: true })
    expect(sent.at(-1)).toHaveProperty('brief', true)
    await expect(asked({ revision: 3 })).rejects.toThrow('could not be saved')
  })

  it.each([
    ['read from it', false],
    ['it answers a save with', true],
  ])('refuses damaged work %s', async (_, write) => {
    const damaged = { ...given, sending: undefined, documents: { 'battle:one': { serverVersion: 'one' } } }
    await expect(asked({ state: damaged }, write)).rejects.toThrow('could not be saved')
  })
})
