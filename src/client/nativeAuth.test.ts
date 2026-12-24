import { afterEach, describe, expect, it, vi } from 'vitest'
import { posthog } from 'posthog-js'
import { NATIVE_EVENTS } from '../contracts/nativeBridge'
import { createElement } from 'react'
import { renderToString } from 'react-dom/server'
import { parseNativeAuthRequest } from '../../mobile/src/nativeAuth'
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

  it('uses a per-flow proof with the retryable authentication protocol', async () => {
    const postMessage = vi.fn()
    vi.stubGlobal('window', { PraetoriumNative: { bridgeVersion: 2 }, ReactNativeWebView: { postMessage } })

    await expect(requestNativeAuth({ action: 'sign-in', provider: 'google', next: '/rosters' })).resolves.toBe(true)
    const message = JSON.parse(postMessage.mock.calls[0]![0]) as { version: number; type: string; challenge: string; verifier: string }
    expect(message).toMatchObject({ version: 2, type: 'native-auth' })
    expect(message.challenge).toHaveLength(43)
    expect(message.verifier).toHaveLength(43)
    expect(message.challenge).not.toBe(message.verifier)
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

  it('keeps a verified shell on the custom scheme until the server can verify its app', async () => {
    const postMessage = vi.fn()
    vi.stubGlobal('window', {
      PraetoriumNative: { bridgeVersion: 3, capabilities: ['verified-auth'] },
      ReactNativeWebView: { postMessage },
    })

    await expect(requestNativeAuth({ action: 'link', provider: 'google', next: '/profile' }, async () => false)).resolves.toBe(true)
    expect(postMessage.mock.calls.map(([message]) => parseNativeAuthRequest(message))).toMatchObject([
      { action: 'link', provider: 'google' },
    ])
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

  it.each<[string, Record<string, unknown> | undefined, boolean, string]>([
    ['the browser', undefined, true, 'browser'],
    ['an installed custom-scheme shell', { bridgeVersion: 3, capabilities: ['github-auth'] }, true, 'custom-scheme'],
    ['a verified shell the server can verify', { bridgeVersion: 3, capabilities: ['verified-auth'] }, true, 'verified'],
    ['a verified shell the server cannot verify', { bridgeVersion: 3, capabilities: ['verified-auth'] }, false, 'custom-scheme'],
    ['a shell whose device cannot prove itself', { bridgeVersion: 3, capabilities: ['verified-auth-unsupported'] }, true, 'custom-scheme'],
  ])('routes %s', (_case, native, verifiedOnServer, route) => {
    vi.stubGlobal('window', native ? { PraetoriumNative: native, ReactNativeWebView: {} } : {})
    expect(nativeAuthRoute(verifiedOnServer)).toBe(route)
  })

  it('keeps the retryable authentication protocol in the version 3 shell', async () => {
    const postMessage = vi.fn()
    vi.stubGlobal('window', { PraetoriumNative: { bridgeVersion: 3 }, ReactNativeWebView: { postMessage } })

    await expect(requestNativeAuth({ action: 'sign-in', provider: 'apple', next: '/rosters' })).resolves.toBe(true)
    const message = JSON.parse(postMessage.mock.calls[0]![0]) as { version: number; provider: string; challenge: string; verifier: string }
    expect(message).toMatchObject({ version: 3, provider: 'apple' })
    expect(message.challenge).toHaveLength(43)
    expect(message.verifier).toHaveLength(43)
  })

  it('asks a shell to link a provider with a public placeholder its parser accepts', async () => {
    const postMessage = vi.fn()
    vi.stubGlobal('window', { PraetoriumNative: { bridgeVersion: 3 }, ReactNativeWebView: { postMessage } })

    await expect(requestNativeAuth({ action: 'link', provider: 'google', next: '/profile' })).resolves.toBe(true)
    // A public value, never a secret: the shell copies it into the address it opens.
    expect(parseNativeAuthRequest(postMessage.mock.calls[0]![0])).toMatchObject({
      action: 'link',
      provider: 'google',
      sessionToken: 'not-a-session-token',
    })
  })
})
