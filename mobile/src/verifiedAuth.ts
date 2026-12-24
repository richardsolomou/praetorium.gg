import { APP_URL } from './navigation'
import { localPath, type NativeAuthCallback, type NativeAuthRequest } from './nativeAuth'
import { SOCIAL_PROVIDERS } from '../../src/authConfig'
import {
  NATIVE_AUTH_RETURN_PATH,
  PKCE_VALUE,
  verifiedNativeAuthClientData,
  type NativeAuthEnding,
  type NativeAuthPlatform,
} from '../../src/contracts/nativeAuth'

const PROVIDERS = new Set<string>(SOCIAL_PROVIDERS)
const ACTIONS = new Set(['link', 'sign-in'])
/** iOS answers an authentication session on an https address only from 17.4; before it, only on a custom scheme. */
const IOS_HTTPS_CALLBACK = [17, 4]

/** What the page asks a verified shell for. The shell makes the PKCE pair itself, so the page never sees the verifier. */
export type VerifiedAuthRequest = Pick<NativeAuthRequest, 'action' | 'provider' | 'next' | 'requestSignUp'>

/** What a verified start hands the shell: the provider's address, and the exchange that alone collects its answer. */
export type VerifiedAuthStart = { url: string; id: string; token: string; challenge: string; verifier: string }

/** The device's half of a verified start: App Attest on iOS, Play Integrity on Android, and SHA-256. */
export type VerifiedAuthDevice = {
  platform: NativeAuthPlatform
  randomBytes(count: number): Uint8Array
  sha256(data: string): Promise<Uint8Array>
  post(path: string, body: Record<string, unknown>): Promise<Response>
  appAttest?: {
    storedKey(): Promise<string | null>
    storeKey(keyId: string | null): Promise<void>
    generateKey(): Promise<string>
    attestKey(keyId: string, challenge: string): Promise<string>
    generateAssertion(keyId: string, challenge: string): Promise<string>
  }
  playIntegrity?: {
    prepare(cloudProjectNumber: string): Promise<void>
    request(requestHash: string): Promise<string>
  }
}

/** The server refused this app, or this app can't make a proof the server would take: trying again won't help. */
export class VerifiedAuthRefused extends Error {}
/** The server answered that it can't check the app just now, or failed. */
export class VerifiedAuthUnavailable extends Error {}
/** No answer came back at all. */
export class VerifiedAuthNetworkError extends Error {}

const INTEGRITY_CODE = /^ERR_APP_INTEGRITY_([A-Z_]{1,60})$/
const UNAVAILABLE_CODES = new Set(['google_server_unavailable', 'server_unavailable', 'client_transient_error', 'too_many_requests'])

/**
 * What stopped a verified sign-in, and the integrity module's own code when it had one: a fixed word such as
 * `play_store_outdated`, never an error's message.
 */
export function verifiedAuthFailure(error: unknown): { reason: NativeAuthEnding; code?: string } {
  if (error instanceof VerifiedAuthRefused) return { reason: 'refused' }
  if (error instanceof VerifiedAuthUnavailable) return { reason: 'unavailable' }
  if (error instanceof VerifiedAuthNetworkError) return { reason: 'network' }
  const code = INTEGRITY_CODE.exec(String((error as { code?: unknown } | null)?.code))?.[1]?.toLowerCase()
  if (!code) return { reason: 'device' }
  return { reason: code === 'network_error' ? 'network' : UNAVAILABLE_CODES.has(code) ? 'unavailable' : 'device', code }
}

/** What the player reads when a verified sign-in stops: a refusal never reads as a lost connection, nor the reverse. */
export function verifiedAuthAlert(reason: NativeAuthEnding, action: VerifiedAuthRequest['action']): { title: string; message: string } {
  const otherwise =
    action === 'link' ? 'or link it from praetorium.gg in your browser.' : 'or sign in with your email and password on this page.'
  switch (reason) {
    case 'network':
      return { title: 'No connection', message: `Praetorium could not be reached. Check your connection and try again.` }
    case 'refused':
      return {
        title: 'This app could not be verified',
        message:
          action === 'link'
            ? "Your connection is fine, but this copy of the app can't link sign-in methods. Install Praetorium from the app store, or link it from praetorium.gg in your browser."
            : "Your connection is fine, but this copy of the app can't sign in this way. Sign in with your email and password on this page instead. If you have no password, enter your email and choose Forgot password? to set one.",
      }
    case 'unavailable':
      return {
        title: 'Could not check this app',
        message: `Praetorium could not check this app just now. Try again in a few minutes, ${otherwise}`,
      }
    default:
      return { title: 'Could not open sign-in', message: `This device could not finish the sign-in check. Try again, ${otherwise}` }
  }
}

export function parseVerifiedAuthRequest(message: string): VerifiedAuthRequest | null {
  try {
    const value = JSON.parse(message) as Record<string, unknown>
    const next = localPath(value.next)
    if (
      value.version !== 3 ||
      value.type !== 'native-auth' ||
      value.protocol !== 'verified' ||
      !ACTIONS.has(String(value.action)) ||
      !PROVIDERS.has(String(value.provider)) ||
      !next
    ) {
      return null
    }
    return {
      action: value.action as VerifiedAuthRequest['action'],
      provider: value.provider as VerifiedAuthRequest['provider'],
      next,
      requestSignUp: value.requestSignUp === true,
    }
  } catch {
    return null
  }
}

/** Whether this iOS version can receive the authentication session's answer on the https return address. */
export function iosHasHttpsCallback(version: string | number) {
  const [major = 0, minor = 0] = String(version).split('.').map(Number)
  return major > IOS_HTTPS_CALLBACK[0]! || (major === IOS_HTTPS_CALLBACK[0] && minor >= IOS_HTTPS_CALLBACK[1]!)
}

/** The capability this shell tells the page: whether it can prove its starts and receive the verified return. */
export function verifiedAuthCapability(device: { platform: string; version: string | number; appAttest: boolean; authTab: boolean }) {
  const verified =
    device.platform === 'ios' ? device.appAttest && iosHasHttpsCallback(device.version) : device.platform === 'android' && device.authTab
  return verified ? 'verified-auth' : 'verified-auth-unsupported'
}

/** The address the provider sends the browser back to, which only this app receives. */
export function verifiedReturnUrl() {
  return new URL(NATIVE_AUTH_RETURN_PATH, APP_URL)
}

/**
 * Reads the address the browser returned on: success with the code collecting the exchange also takes, the server's
 * refusal, or not the return address at all.
 */
export function parseVerifiedReturn(value: string): { kind: 'success'; code: string } | { kind: 'error' } | null {
  try {
    const url = new URL(value)
    const expected = verifiedReturnUrl()
    if (url.origin !== expected.origin || url.pathname !== expected.pathname) return null
    const code = url.searchParams.get('code')
    return !url.searchParams.has('error') && code && /^[\w-]{32,128}$/.test(code) ? { kind: 'success', code } : { kind: 'error' }
  } catch {
    return null
  }
}

/** The exchange the shell's WebView collects once the return arrives, in the shape the custom-scheme flow delivers. */
export function verifiedAuthCallback(
  request: VerifiedAuthRequest,
  start: VerifiedAuthStart,
  code: string,
): Extract<NativeAuthCallback, { kind: 'success' }> {
  return {
    kind: 'success',
    action: request.action,
    provider: request.provider,
    next: request.next,
    challenge: start.challenge,
    id: start.id,
    token: start.token,
    verifier: start.verifier,
    code,
  }
}

function base64Url(bytes: Uint8Array) {
  let binary = ''
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '')
}

function hex(bytes: Uint8Array) {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('')
}

async function json<T>(response: Response): Promise<T> {
  if (response.status === 403) throw new VerifiedAuthRefused(`Verified sign-in refused (${response.status})`)
  if (!response.ok) throw new VerifiedAuthUnavailable(`Verified sign-in failed (${response.status})`)
  return (await response.json()) as T
}

/** Posts to a verified endpoint; a request that gets no answer is the network's failure, never the server's refusal. */
async function ask<T>(device: VerifiedAuthDevice, step: 'nonce' | 'key' | 'start', body: Record<string, unknown>) {
  const response = await device.post(`/api/auth/native-auth-token/verified/${step}`, body).catch((cause: unknown) => {
    throw new VerifiedAuthNetworkError(`Verified sign-in got no answer (${step})`, { cause })
  })
  return json<T>(response)
}

const nonce = (device: VerifiedAuthDevice, purpose?: 'key') =>
  ask<{ nonce: string; cloudProjectNumber?: string }>(device, 'nonce', { platform: device.platform, ...(purpose ? { purpose } : {}) })

/** The App Attest key this app proves its starts with, registering a new one with the server when it has none. */
async function appAttestKey(device: VerifiedAuthDevice, appAttest: NonNullable<VerifiedAuthDevice['appAttest']>) {
  const stored = await appAttest.storedKey()
  if (stored) return stored
  const keyId = await appAttest.generateKey()
  const { nonce: challenge } = await nonce(device, 'key')
  const attestation = await appAttest.attestKey(keyId, challenge)
  await ask(device, 'key', { nonce: challenge, keyId, attestation })
  await appAttest.storeKey(keyId)
  return keyId
}

let preparedCloudProject: string | null = null

/**
 * A Play Integrity token for `requestHash`, preparing the provider once per process. Google expires a prepared provider,
 * so when one this process prepared earlier fails, it is prepared again and asked once more.
 */
async function playIntegrityToken(playIntegrity: NonNullable<VerifiedAuthDevice['playIntegrity']>, project: string, requestHash: string) {
  const prepare = async () => {
    preparedCloudProject = null
    await playIntegrity.prepare(project)
    preparedCloudProject = project
  }
  const reused = preparedCloudProject === project
  if (!reused) await prepare()
  try {
    return await playIntegrity.request(requestHash)
  } catch (error) {
    if (!reused) {
      preparedCloudProject = null
      throw error
    }
    await prepare()
    return playIntegrity.request(requestHash)
  }
}

async function startOnce(request: VerifiedAuthRequest, device: VerifiedAuthDevice): Promise<VerifiedAuthStart> {
  const verifier = base64Url(device.randomBytes(32))
  const challenge = base64Url(await device.sha256(verifier))
  if (!PKCE_VALUE.test(verifier) || !PKCE_VALUE.test(challenge)) throw new Error('Could not make a PKCE pair')
  const keyId = device.platform === 'ios' && device.appAttest ? await appAttestKey(device, device.appAttest) : undefined
  const issued = await nonce(device)
  const start = { ...request, platform: device.platform, nonce: issued.nonce, challenge }
  const clientData = verifiedNativeAuthClientData({ ...start, origin: new URL(APP_URL).origin })
  let proof: Record<string, string>
  if (device.platform === 'ios') {
    if (!device.appAttest || !keyId) throw new VerifiedAuthRefused('App Attest is unavailable')
    // A reinstall keeps the stored key id but empties the Secure Enclave, so a key App Attest calls invalid counts as
    // refused. Any other failure, such as a passing system one, keeps the key for the next try.
    const assertion = await device.appAttest.generateAssertion(keyId, clientData).catch((error: unknown) => {
      if ((error as { code?: unknown } | null)?.code === 'ERR_APP_INTEGRITY_INVALID_KEY') {
        throw new VerifiedAuthRefused('App Attest no longer holds its key')
      }
      throw error
    })
    proof = { keyId, assertion }
  } else {
    if (!device.playIntegrity || !issued.cloudProjectNumber) throw new VerifiedAuthRefused('Play Integrity is unavailable')
    proof = {
      integrityToken: await playIntegrityToken(device.playIntegrity, issued.cloudProjectNumber, hex(await device.sha256(clientData))),
    }
  }
  const started = await ask<{ url: string; id: string; token: string }>(device, 'start', { ...start, ...proof })
  return { ...started, challenge, verifier }
}

/**
 * Proves a provider start to the server and returns the provider's address. When a stored App Attest key fails, refused
 * by the server, which forgets it if its counter or record is lost, or gone from the Secure Enclave after a reinstall, the
 * shell drops the key and proves the start once more with a fresh one.
 */
export async function startVerifiedAuth(request: VerifiedAuthRequest, device: VerifiedAuthDevice) {
  const hadKey = device.platform === 'ios' && Boolean(await device.appAttest?.storedKey())
  try {
    return await startOnce(request, device)
  } catch (error) {
    if (!(error instanceof VerifiedAuthRefused) || !hadKey) throw error
    await device.appAttest!.storeKey(null)
    return startOnce(request, device)
  }
}

/** Resets the Play Integrity provider this process prepared, for tests. */
export function resetPreparedPlayIntegrity() {
  preparedCloudProject = null
}
