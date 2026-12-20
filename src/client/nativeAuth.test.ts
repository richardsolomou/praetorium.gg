import { afterEach, describe, expect, it, vi } from 'vitest'
import { createElement } from 'react'
import { renderToString } from 'react-dom/server'
import { canUseGithubAuth, hasNativeAuthBridge, nativeAuthRoute, requestNativeAuth, useGithubAuthAvailability } from './nativeAuth'

describe('native auth web bridge', () => {
  afterEach(() => vi.unstubAllGlobals())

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

  it('asks a verified shell to prove its own start, sending it no PKCE pair', async () => {
    const postMessage = vi.fn()
    vi.stubGlobal('window', {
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

  it.each<[string, Record<string, unknown>, boolean]>([
    ['an installed shell before the verified one', { bridgeVersion: 3, capabilities: ['github-auth'] }, true],
    ['a version 2 shell', { bridgeVersion: 2 }, true],
    ['a verified shell the server cannot verify', { bridgeVersion: 3, capabilities: ['verified-auth'] }, false],
    ['a shell whose device cannot prove itself', { bridgeVersion: 3, capabilities: ['verified-auth-unsupported'] }, true],
  ])('asks %s for nothing, since the server answers only a start the app proves', async (_case, native, verifiedOnServer) => {
    const postMessage = vi.fn()
    vi.stubGlobal('window', { PraetoriumNative: native, ReactNativeWebView: { postMessage } })

    await expect(requestNativeAuth({ action: 'link', provider: 'google', next: '/profile' }, async () => verifiedOnServer)).resolves.toBe(
      true,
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

  it.each<[string, Record<string, unknown> | undefined, boolean, string]>([
    ['the browser', undefined, true, 'browser'],
    ['an installed shell before the verified one', { bridgeVersion: 3, capabilities: ['github-auth'] }, true, 'update'],
    ['a verified shell the server can verify', { bridgeVersion: 3, capabilities: ['verified-auth'] }, true, 'verified'],
    ['a verified shell the server cannot verify', { bridgeVersion: 3, capabilities: ['verified-auth'] }, false, 'unavailable'],
    ['a shell whose device cannot prove itself', { bridgeVersion: 3, capabilities: ['verified-auth-unsupported'] }, true, 'unavailable'],
  ])('routes %s', (_case, native, verifiedOnServer, route) => {
    vi.stubGlobal('window', native ? { PraetoriumNative: native, ReactNativeWebView: {} } : {})
    expect(nativeAuthRoute(verifiedOnServer)).toBe(route)
  })
})
