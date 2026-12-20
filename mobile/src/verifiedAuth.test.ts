import { afterEach, describe, expect, it } from 'vitest'
import { verifiedNativeAuthClientData } from '../../src/contracts/nativeAuth'
import { nativeAuthExchangeScript, parseNativeAuthRequest } from './nativeAuth'
import {
  parseVerifiedAuthRequest,
  parseVerifiedReturn,
  resetPreparedPlayIntegrity,
  startVerifiedAuth,
  verifiedAuthCallback,
  verifiedAuthCapability,
  VerifiedAuthRefused,
  type VerifiedAuthDevice,
} from './verifiedAuth'

// Web Crypto, as on the device: the shell's own types know no Node modules.
const sha256 = async (data: string) => new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(data)))
const randomBytes = (count: number) => crypto.getRandomValues(new Uint8Array(count))
const base64Url = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replace(/=+$/, '')
const hex = (bytes: Uint8Array) => Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('')
const request = { action: 'sign-in' as const, provider: 'google' as const, next: '/rosters', requestSignUp: false }

/** A server that keeps what each endpoint received, and answers each start the way the real one checks it. */
function fakeServer(options: { refuseStartsWithKey?: string } = {}) {
  const calls: Array<{ path: string; body: Record<string, unknown> }> = []
  let issued = 0
  const post = async (path: string, body: Record<string, unknown>) => {
    calls.push({ path, body })
    if (path.endsWith('/verified/nonce')) {
      issued += 1
      return Response.json({
        nonce: `nonce-${issued}`.padEnd(43, 'n'),
        ...(body.platform === 'android' ? { cloudProjectNumber: '42' } : {}),
      })
    }
    if (path.endsWith('/verified/key')) return Response.json({ ok: true })
    if (body.keyId && body.keyId === options.refuseStartsWithKey) return new Response(null, { status: 403 })
    return Response.json({ url: 'https://accounts.example/authorize', id: 'i'.repeat(32), token: 't'.repeat(43) })
  }
  return { calls, post }
}

function iosDevice(post: VerifiedAuthDevice['post'], stored: string | null = null) {
  const keys: { current: string | null; generated: number } = { current: stored, generated: 0 }
  const device: VerifiedAuthDevice = {
    platform: 'ios',
    randomBytes,
    sha256,
    post,
    appAttest: {
      storedKey: async () => keys.current,
      storeKey: async (keyId) => {
        keys.current = keyId
      },
      generateKey: async () => `key-${(keys.generated += 1)}`,
      attestKey: async (keyId, challenge) => `attestation:${keyId}:${challenge}`,
      generateAssertion: async (keyId, clientData) => `assertion:${keyId}:${clientData}`,
    },
  }
  return { device, keys }
}

/** What the server rebuilds from a start's body, which the app's proof must cover exactly. */
const serverClientData = (body: Record<string, unknown>) =>
  verifiedNativeAuthClientData({
    platform: body.platform as 'ios' | 'android',
    origin: 'https://praetorium.gg',
    nonce: body.nonce as string,
    action: body.action as 'sign-in',
    provider: body.provider as string,
    next: body.next as string,
    requestSignUp: body.requestSignUp as boolean,
    challenge: body.challenge as string,
  })

describe('verified native sign-in in the shell', () => {
  afterEach(() => resetPreparedPlayIntegrity())

  it('reads only a verified request from the page', () => {
    const verified = { version: 3, type: 'native-auth', protocol: 'verified', ...request }
    expect(parseVerifiedAuthRequest(JSON.stringify(verified))).toEqual(request)
    expect(parseVerifiedAuthRequest(JSON.stringify({ ...verified, protocol: undefined }))).toBeNull()
    expect(parseVerifiedAuthRequest(JSON.stringify({ ...verified, next: 'https://evil.example/' }))).toBeNull()
    expect(parseVerifiedAuthRequest(JSON.stringify({ ...verified, provider: 'myspace' }))).toBeNull()
    // The custom-scheme parser never takes a verified request, which carries no PKCE pair.
    expect(parseNativeAuthRequest(JSON.stringify(verified))).toBeNull()
  })

  it.each([
    ['iOS 17.4 with App Attest', { platform: 'ios', version: '17.4', appAttest: true, authTab: false }, 'verified-auth'],
    ['iOS 18 with App Attest', { platform: 'ios', version: '18.0.1', appAttest: true, authTab: false }, 'verified-auth'],
    [
      'iOS 17.3, without the https callback',
      { platform: 'ios', version: '17.3', appAttest: true, authTab: false },
      'verified-auth-unsupported',
    ],
    ['iOS without App Attest', { platform: 'ios', version: '18.0', appAttest: false, authTab: false }, 'verified-auth-unsupported'],
    ['Android with Auth Tab', { platform: 'android', version: 35, appAttest: false, authTab: true }, 'verified-auth'],
    ['Android without Auth Tab', { platform: 'android', version: 35, appAttest: false, authTab: false }, 'verified-auth-unsupported'],
  ])('tells the page %s', (_case, device, capability) => {
    expect(verifiedAuthCapability(device)).toBe(capability)
  })

  const code = 'c'.repeat(43)
  it.each([
    [`https://praetorium.gg/native-auth/return?code=${code}`, { kind: 'success', code }],
    ['https://praetorium.gg/native-auth/return', { kind: 'error' }],
    ['https://praetorium.gg/native-auth/return?code=short', { kind: 'error' }],
    [`https://praetorium.gg/native-auth/return?error=access_denied&code=${code}`, { kind: 'error' }],
    ['https://praetorium.gg/native-auth', null],
    [`https://praetorium.gg.evil.example/native-auth/return?code=${code}`, null],
    ['praetorium://auth?token=x', null],
  ])('reads the return %s', (url, result) => {
    expect(parseVerifiedReturn(url)).toEqual(result)
  })

  it('collects the exchange with the code only the return carried', () => {
    const start = { url: 'https://accounts.example/authorize', id: 'i'.repeat(32), token: 't'.repeat(43), challenge: 'x', verifier: 'v' }
    const callback = verifiedAuthCallback(request, start, code)
    const form: Record<string, string> = {}
    const element = (tag: string) =>
      tag === 'form'
        ? { append: (input: { name: string; value: string }) => (form[input.name] = input.value), submit: () => {} }
        : { name: '', value: '' }
    // oxlint-disable-next-line typescript/no-implied-eval -- Execute the injected script the way the WebView does.
    new Function('document', 'sessionStorage', 'window', nativeAuthExchangeScript(callback))(
      { createElement: element, documentElement: { append: () => {} } },
      { setItem: () => {} },
      {},
    )
    expect(form).toEqual({ id: start.id, token: start.token, verifier: 'v', code, navigation: '1' })
  })

  it('registers an App Attest key once, then asserts exactly the start the server rebuilds', async () => {
    const server = fakeServer()
    const { device, keys } = iosDevice(server.post)

    const start = await startVerifiedAuth(request, device)

    expect(server.calls.map((call) => call.path.split('/').pop())).toEqual(['nonce', 'key', 'nonce', 'start'])
    const [, key, , started] = server.calls
    const firstNonce = 'nonce-1'.padEnd(43, 'n')
    expect(key!.body).toEqual({ nonce: firstNonce, keyId: 'key-1', attestation: `attestation:key-1:${firstNonce}` })
    expect(started!.body.nonce).not.toBe(firstNonce)
    expect(started!.body.assertion).toBe(`assertion:key-1:${serverClientData(started!.body)}`)
    expect(started!.body.challenge).toBe(base64Url(await sha256(start.verifier)))
    expect(keys.current).toBe('key-1')
    expect(verifiedAuthCallback(request, start, 'c'.repeat(43))).toMatchObject({
      kind: 'success',
      id: start.id,
      token: start.token,
      verifier: start.verifier,
    })

    await startVerifiedAuth(request, device)
    expect(server.calls.slice(4).map((call) => call.path.split('/').pop())).toEqual(['nonce', 'start'])
  })

  it('replaces a stored key the server no longer accepts', async () => {
    const server = fakeServer({ refuseStartsWithKey: 'lost-key' })
    const { device, keys } = iosDevice(server.post, 'lost-key')

    await expect(startVerifiedAuth(request, device)).resolves.toMatchObject({ id: 'i'.repeat(32) })
    expect(keys.current).toBe('key-1')
    expect(server.calls.map((call) => call.path.split('/').pop())).toEqual(['nonce', 'start', 'nonce', 'key', 'nonce', 'start'])
  })

  it('stops at a refusal it cannot fix', async () => {
    const { device } = iosDevice(async () => new Response(null, { status: 403 }))
    await expect(startVerifiedAuth(request, device)).rejects.toBeInstanceOf(VerifiedAuthRefused)
  })

  it('asks Play Integrity for the hex SHA-256 of the start, preparing its provider once', async () => {
    const server = fakeServer()
    const prepared: string[] = []
    const hashes: string[] = []
    const device: VerifiedAuthDevice = {
      platform: 'android',
      randomBytes,
      sha256,
      post: server.post,
      playIntegrity: {
        prepare: async (project) => {
          prepared.push(project)
        },
        request: async (hash) => {
          hashes.push(hash)
          return `token-for-${hash}`
        },
      },
    }

    await startVerifiedAuth(request, device)
    await startVerifiedAuth({ ...request, action: 'link' }, device)

    expect(prepared).toEqual(['42'])
    const starts = server.calls.filter((call) => call.path.endsWith('/start'))
    expect(starts.map((call) => call.body.integrityToken)).toEqual(
      await Promise.all(starts.map(async (call) => `token-for-${hex(await sha256(serverClientData(call.body)))}`)),
    )
    expect(hashes).toHaveLength(2)
  })
})
