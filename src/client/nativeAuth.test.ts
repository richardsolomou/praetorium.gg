import { afterEach, describe, expect, it, vi } from 'vitest'
import { posthog } from 'posthog-js'
import { NATIVE_EVENTS } from '../contracts/nativeBridge'
import { createElement } from 'react'
import { renderToString } from 'react-dom/server'
import { canUseGithubAuth, hasNativeAuthBridge, nativeAuthRoute, requestNativeAuth, useGithubAuthAvailability } from './nativeAuth'

describe('native auth web bridge', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it('offers GitHub only where its authentication handoff is supported', () => {
    vi.stubGlobal('window', undefined)
    const web = canUseGithubAuth()
    vi.stubGlobal('window', { PraetoriumNative: { bridgeVersion: 3, capabilities: ['account'] }, ReactNativeWebView: {} })
    const olderShell = canUseGithubAuth()
    vi.stubGlobal('window', { PraetoriumNative: { bridgeVersion: 3, capabilities: ['github-auth'] }, ReactNativeWebView: {} })

    expect([web, olderShell, canUseGithubAuth()]).toEqual([true, false, true])
  })

  it('keeps the server frame stable before an older shell is detected', () => {
    vi.stubGlobal('window', { PraetoriumNative: { bridgeVersion: 3, capabilities: ['account'] }, ReactNativeWebView: {} })
    const GithubOption = () => (useGithubAuthAvailability() ? 'GitHub' : 'Unavailable')

    expect(renderToString(createElement(GithubOption))).toBe('GitHub')
  })

  it('does not send messages to an older shell without a bridge version', async () => {
    const postMessage = vi.fn()
    vi.stubGlobal('window', { ReactNativeWebView: { postMessage } })

    expect(hasNativeAuthBridge()).toBe(false)
    await expect(requestNativeAuth({ action: 'sign-in', provider: 'google', next: '/rosters' })).resolves.toBe(false)
    expect(postMessage).not.toHaveBeenCalled()
  })

  it('records once why a verified sign-in ended in the shell, with fixed words only', async () => {
    const shell = Object.assign(new EventTarget(), {
      PraetoriumNative: { bridgeVersion: 3, capabilities: ['verified-auth'] },
      ReactNativeWebView: { postMessage: vi.fn() },
    })
    vi.stubGlobal('window', shell)
    vi.stubGlobal('navigator', { userAgent: 'Mozilla/5.0 (Linux; Android 15) PraetoriumNative/1.6.3' })
    const capture = vi.spyOn(posthog, 'capture').mockReturnValue(undefined)
    const ended = (detail: unknown) => shell.dispatchEvent(new CustomEvent(NATIVE_EVENTS.authEnded, { detail }))
    const ask = () => requestNativeAuth({ action: 'sign-in', provider: 'google', next: '/rosters' }, async () => true)

    // The second request replaces the first, so one ending is one event.
    await ask()
    await ask()
    ended({ reason: 'something new' })
    ended({ reason: 'app_check_failed', code: 'play_store_outdated', message: 'private' })
    ended({ reason: 'app_refused' })
    await ask()
    ended({ reason: 'app_refused', code: 'player@example.com' })

    const context = { action: 'sign-in', method: 'google', native: true, verified: true, platform: 'android', app_version: '1.6.3' }
    expect(capture.mock.calls).toEqual([
      ['account_authentication_failed', { ...context, reason: 'app_check_failed', device_code: 'play_store_outdated' }],
      ['account_authentication_failed', { ...context, reason: 'app_refused' }],
    ])
  })

  it('asks a verified shell to prove its own start, sending it no PKCE pair', async () => {
    const postMessage = vi.fn()
    vi.stubGlobal('window', {
      addEventListener: vi.fn(),
      PraetoriumNative: { bridgeVersion: 3, capabilities: ['verified-auth'] },
      ReactNativeWebView: { postMessage },
    })

    await expect(requestNativeAuth({ action: 'sign-in', provider: 'apple', next: '/rosters' }, async () => true)).resolves.toBe(true)
    expect(JSON.parse(postMessage.mock.calls[0]![0])).toEqual({
      version: 3,
      type: 'native-auth',
      protocol: 'verified',
      action: 'sign-in',
      provider: 'apple',
      next: '/rosters',
    })
  })

  it.each<[string, Record<string, unknown>]>([
    ['an installed shell before the verified one', { bridgeVersion: 3, capabilities: ['github-auth'] }],
    ['a version 2 shell', { bridgeVersion: 2 }],
    ['a shell whose device cannot prove itself', { bridgeVersion: 3, capabilities: ['verified-auth-unsupported'] }],
  ])('asks %s for nothing, since the server answers only a start the app proves', async (_case, native) => {
    const postMessage = vi.fn()
    vi.stubGlobal('window', { PraetoriumNative: native, ReactNativeWebView: { postMessage } })

    await expect(requestNativeAuth({ action: 'link', provider: 'google', next: '/profile' }, async () => true)).resolves.toBe(true)
    expect(postMessage).not.toHaveBeenCalled()
  })

  it('tells the page a verified shell cannot sign in now when the server does not verify it at the tap, asking the shell for nothing', async () => {
    const postMessage = vi.fn()
    vi.stubGlobal('window', {
      PraetoriumNative: { bridgeVersion: 3, capabilities: ['verified-auth'] },
      ReactNativeWebView: { postMessage },
    })

    await expect(requestNativeAuth({ action: 'sign-in', provider: 'google', next: '/rosters' }, async () => false)).rejects.toThrow(
      'Provider sign-in isn’t available in this app right now.',
    )
    expect(postMessage).not.toHaveBeenCalled()
  })

  it('asks a verified shell for nothing when it cannot read whether the server verifies it, so the page offers a retry', async () => {
    const postMessage = vi.fn()
    vi.stubGlobal('window', {
      PraetoriumNative: { bridgeVersion: 3, capabilities: ['verified-auth'] },
      ReactNativeWebView: { postMessage },
    })
    const offline = new TypeError('Load failed')

    await expect(requestNativeAuth({ action: 'link', provider: 'google', next: '/profile' }, () => Promise.reject(offline))).rejects.toBe(
      offline,
    )
    expect(postMessage).not.toHaveBeenCalled()
  })

  // A verified shell keeps its providers whatever the server last said: the tap reads it fresh, so a pause that ends
  // later in the session never hides them.
  it.each<[string, Record<string, unknown> | undefined, string]>([
    ['the browser', undefined, 'browser'],
    ['an installed shell before the verified one', { bridgeVersion: 3, capabilities: ['github-auth'] }, 'update'],
    ['a verified shell', { bridgeVersion: 3, capabilities: ['verified-auth'] }, 'verified'],
    ['a shell whose device cannot prove itself', { bridgeVersion: 3, capabilities: ['verified-auth-unsupported'] }, 'unavailable'],
  ])('routes %s', (_case, native, route) => {
    vi.stubGlobal('window', native ? { PraetoriumNative: native, ReactNativeWebView: {} } : {})
    expect(nativeAuthRoute()).toBe(route)
  })
})
