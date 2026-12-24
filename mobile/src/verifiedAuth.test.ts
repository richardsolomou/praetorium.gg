import { afterEach, describe, expect, it } from 'vitest'
import { verifiedNativeAuthClientData } from '../../src/contracts/nativeAuth'
import { nativeAuthExchangeScript, parseNativeAuthRequest } from './nativeAuth'
import {
  parseVerifiedAuthRequest,
  parseVerifiedReturn,
  resetPreparedPlayIntegrity,
  startVerifiedAuth,
  verifiedAuthAlert,
  verifiedAuthCallback,
  verifiedAuthCapability,
  verifiedAuthFailure,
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

/**
 * A server that checks each request the way the real one does: every nonce is spent once, a key registers only with an
 * attestation over its nonce, and a start passes only with a proof over exactly the client data it rebuilds.
 */
function fakeServer(options: { registered?: string[] } = {}) {
  const nonces = new Set<string>()
  const keys = new Set(options.registered)
  const starts: Array<Record<string, unknown>> = []
  let issued = 0
  const spend = (nonce: unknown) => typeof nonce === 'string' && nonces.delete(nonce)
  const refuse = () => new Response(null, { status: 403 })
  const post = async (path: string, body: Record<string, unknown>) => {
    const keyId = String(body.keyId)
    if (path.endsWith('/verified/nonce')) {
      const nonce = `nonce-${(issued += 1)}`.padEnd(43, 'n')
      nonces.add(nonce)
      return Response.json({ nonce, ...(body.platform === 'android' ? { cloudProjectNumber: '42' } : {}) })
    }
    if (path.endsWith('/verified/key')) {
      if (!spend(body.nonce) || body.attestation !== `attestation:${keyId}:${String(body.nonce)}`) return refuse()
      keys.add(keyId)
      return Response.json({ ok: true })
    }
    if (!spend(body.nonce)) return refuse()
    const clientData = serverClientData(body)
    const proven =
      body.platform === 'ios'
        ? keys.has(keyId) && body.assertion === `assertion:${keyId}:${clientData}`
        : body.integrityToken === `token-for-${hex(await sha256(clientData))}`
    if (!proven) return refuse()
    starts.push(body)
    return Response.json({ url: 'https://accounts.example/authorize', id: 'i'.repeat(32), token: 't'.repeat(43) })
  }
  return { post, starts }
}

/** An error as Expo's native modules throw one, with its `code`. */
const codedError = (code: string) => Object.assign(new Error(`[ExpoAppIntegrity]: ${code}`), { code })

/** An iPhone whose Secure Enclave holds `enclave`; a stored key id it no longer holds is one a reinstall left behind. */
function iosDevice(post: VerifiedAuthDevice['post'], stored: string | null = null, enclave: string[] = stored ? [stored] : []) {
  const held = new Set(enclave)
  const keys: { current: string | null } = { current: stored }
  let generated = 0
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
      generateKey: async () => {
        const keyId = `key-${(generated += 1)}`
        held.add(keyId)
        return keyId
      },
      attestKey: async (keyId, challenge) => `attestation:${keyId}:${challenge}`,
      generateAssertion: async (keyId, clientData) => {
        if (!held.has(keyId)) throw codedError('ERR_APP_INTEGRITY_INVALID_KEY')
        return `assertion:${keyId}:${clientData}`
      },
    },
  }
  return { device, keys }
}

/** An Android phone whose Play Integrity provider answers only once it is prepared for project 42, until Google expires it. */
function androidDevice(post: VerifiedAuthDevice['post']) {
  const provider: { prepared: string | null } = { prepared: null }
  const device: VerifiedAuthDevice = {
    platform: 'android',
    randomBytes,
    sha256,
    post,
    playIntegrity: {
      prepare: async (project) => {
        provider.prepared = project
      },
      request: async (hash) => {
        if (provider.prepared !== '42') throw new Error('ERR_APP_INTEGRITY_PROVIDER_INVALID')
        return `token-for-${hash}`
      },
    },
  }
  return { device, provider }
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
    await startVerifiedAuth({ ...request, action: 'link' }, device)

    // A second key would be key-2: the first start registered one, and the next proved itself with it.
    expect([keys.current, server.starts.map((started) => started.keyId)]).toEqual(['key-1', ['key-1', 'key-1']])
    expect(server.starts[0]!.challenge).toBe(base64Url(await sha256(start.verifier)))
    expect(verifiedAuthCallback(request, start, 'c'.repeat(43))).toMatchObject({
      kind: 'success',
      id: start.id,
      token: start.token,
      verifier: start.verifier,
    })
  })

  it('replaces a stored key the server no longer accepts', async () => {
    const server = fakeServer()
    const { device, keys } = iosDevice(server.post, 'lost-key')

    await expect(startVerifiedAuth(request, device)).resolves.toMatchObject({ id: 'i'.repeat(32) })
    expect([keys.current, server.starts.map((started) => started.keyId)]).toEqual(['key-1', ['key-1']])
  })

  it('replaces a stored key a reinstall took out of the Secure Enclave', async () => {
    const server = fakeServer({ registered: ['gone-key'] })
    const { device, keys } = iosDevice(server.post, 'gone-key', [])

    await expect(startVerifiedAuth(request, device)).resolves.toMatchObject({ id: 'i'.repeat(32) })
    expect([keys.current, server.starts.map((started) => started.keyId)]).toEqual(['key-1', ['key-1']])
  })

  it('keeps a stored key whose signing failed for another reason, such as a passing system failure', async () => {
    const server = fakeServer({ registered: ['held-key'] })
    const { device, keys } = iosDevice(server.post, 'held-key')
    const failure = codedError('ERR_APP_INTEGRITY_SYSTEM_FAILURE')
    const appAttest = device.appAttest!
    const failingOnce = { ...device, appAttest: { ...appAttest, generateAssertion: async () => Promise.reject(failure) } }

    await expect(startVerifiedAuth(request, failingOnce)).rejects.toBe(failure)
    await expect(startVerifiedAuth(request, device)).resolves.toMatchObject({ id: 'i'.repeat(32) })
    expect([keys.current, server.starts.map((started) => started.keyId)]).toEqual(['held-key', ['held-key']])
  })

  it.each<[string, (path: string) => Promise<Response>, string]>([
    ['a refusal', async () => new Response(null, { status: 403 }), 'refused'],
    ['a server that cannot check it just now', async () => new Response(null, { status: 503 }), 'unavailable'],
    ['a spent rate limit', async () => new Response(null, { status: 429 }), 'unavailable'],
    ['a request that got no answer', () => Promise.reject(new TypeError('Network request failed')), 'network'],
  ])('tells %s apart from the others', async (_case, answer, reason) => {
    const { device } = androidDevice(answer)
    const error: unknown = await startVerifiedAuth(request, device).catch((thrown: unknown) => thrown)
    expect(verifiedAuthFailure(error)).toEqual({ reason })
  })

  it.each([
    ['ERR_APP_INTEGRITY_NETWORK_ERROR', { reason: 'network', code: 'network_error' }],
    ['ERR_APP_INTEGRITY_GOOGLE_SERVER_UNAVAILABLE', { reason: 'unavailable', code: 'google_server_unavailable' }],
    ['ERR_APP_INTEGRITY_PLAY_STORE_OUTDATED', { reason: 'device', code: 'play_store_outdated' }],
    ['ERR_SOMETHING_ELSE', { reason: 'device' }],
  ])("reads the integrity module's %s", (thrown, failure) => {
    expect(verifiedAuthFailure(codedError(thrown))).toEqual(failure)
  })

  it('offers the password after a refusal without blaming the connection, and blames it only when no answer came', () => {
    const refused = verifiedAuthAlert('refused', 'sign-in')
    const offline = verifiedAuthAlert('network', 'sign-in')
    expect([refused.message.includes('email and password'), refused.message.includes('Check your connection')]).toEqual([true, false])
    expect(offline.message).toContain('Check your connection')
    // Linking happens signed in, where a password signs nobody in.
    expect(verifiedAuthAlert('refused', 'link').message).not.toContain('password')
  })

  it('stops at a refusal it cannot fix', async () => {
    const { device } = iosDevice(async () => new Response(null, { status: 403 }))
    await expect(startVerifiedAuth(request, device)).rejects.toBeInstanceOf(VerifiedAuthRefused)
  })

  it('proves each start with a Play Integrity token over the hex SHA-256 of what the server rebuilds', async () => {
    const server = fakeServer()
    const { device } = androidDevice(server.post)

    await startVerifiedAuth(request, device)
    await startVerifiedAuth({ ...request, action: 'link' }, device)

    expect(server.starts.map((started) => started.action)).toEqual(['sign-in', 'link'])
  })

  it('prepares Play Integrity again once Google expires the provider this process prepared', async () => {
    const server = fakeServer()
    const { device, provider } = androidDevice(server.post)
    await startVerifiedAuth(request, device)

    provider.prepared = null
    await expect(startVerifiedAuth({ ...request, action: 'link' }, device)).resolves.toMatchObject({ id: 'i'.repeat(32) })
    expect(server.starts.map((started) => started.action)).toEqual(['sign-in', 'link'])
  })
})
