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

/** The shell makes the PKCE pair itself, so the page never sees the verifier. */
export type VerifiedAuthRequest = Pick<NativeAuthRequest, 'action' | 'provider' | 'next' | 'requestSignUp'>

/** The exchange (`id`, `token`) alone collects the provider's answer. */
export type VerifiedAuthStart = { url: string; id: string; token: string; challenge: string; verifier: string }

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

/** The integrity module's own errors pass through as they are. */
export class VerifiedAuthFailed extends Error {
  constructor(
    readonly reason: Extract<NativeAuthEnding, 'app_refused' | 'app_check_unavailable' | 'app_check_failed' | 'network'>,
    message: string,
    options?: { cause: unknown },
  ) {
    super(message, options)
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

export function iosHasHttpsCallback(version: string | number) {
  const [major = 0, minor = 0] = String(version).split('.').map(Number)
  return major > IOS_HTTPS_CALLBACK[0]! || (major === IOS_HTTPS_CALLBACK[0] && minor >= IOS_HTTPS_CALLBACK[1]!)
}

export function verifiedAuthCapability(device: { platform: string; version: string | number; appAttest: boolean; authTab: boolean }) {
  const verified =
    device.platform === 'ios' ? device.appAttest && iosHasHttpsCallback(device.version) : device.platform === 'android' && device.authTab
  return verified ? 'verified-auth' : 'verified-auth-unsupported'
}

export function verifiedReturnUrl() {
  return new URL(NATIVE_AUTH_RETURN_PATH, APP_URL)
}

/** Null when it is not the return address at all. */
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

/** The same shape as the custom-scheme flow delivers. */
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

/** A request that gets no answer is the network's failure, never the server's refusal. */
async function ask<T>(device: VerifiedAuthDevice, step: 'nonce' | 'key' | 'start', body: Record<string, unknown>): Promise<T> {
  const response = await device.post(`/api/auth/native-auth-token/verified/${step}`, body).catch((cause: unknown) => {
    throw new VerifiedAuthFailed('network', `Verified sign-in got no answer (${step})`, { cause })
  })
  const { ok, status } = response
  if (status === 403) throw new VerifiedAuthFailed('app_refused', `Verified sign-in refused (${status})`)
  if (status === 429 || status >= 500) throw new VerifiedAuthFailed('app_check_unavailable', `Verified sign-in unavailable (${status})`)
  if (!ok) throw new VerifiedAuthFailed('app_check_failed', `Verified sign-in failed (${status})`)
  return (await response.json()) as T
}

const nonce = (device: VerifiedAuthDevice, purpose?: 'key') =>
  ask<{ nonce: string; cloudProjectNumber?: string }>(device, 'nonce', { platform: device.platform, ...(purpose ? { purpose } : {}) })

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

/** Google expires a prepared provider, so one prepared earlier that fails is prepared again and asked once more. */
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
    if (!device.appAttest || !keyId) throw new VerifiedAuthFailed('app_refused', 'App Attest is unavailable')
    // A reinstall keeps the stored key id but empties the Secure Enclave, so only an invalid key counts as refused and
    // any other failure keeps it.
    const assertion = await device.appAttest.generateAssertion(keyId, clientData).catch((error: unknown) => {
      if ((error as { code?: unknown } | null)?.code === 'ERR_APP_INTEGRITY_INVALID_KEY') {
        throw new VerifiedAuthFailed('app_refused', 'App Attest no longer holds its key')
      }
      throw error
    })
    proof = { keyId, assertion }
  } else {
    if (!device.playIntegrity || !issued.cloudProjectNumber) throw new VerifiedAuthFailed('app_refused', 'Play Integrity is unavailable')
    proof = {
      integrityToken: await playIntegrityToken(device.playIntegrity, issued.cloudProjectNumber, hex(await device.sha256(clientData))),
    }
  }
  const started = await ask<{ url: string; id: string; token: string }>(device, 'start', { ...start, ...proof })
  return { ...started, challenge, verifier }
}

/**
 * A stored App Attest key can be refused by the server or gone after a reinstall, so the shell drops it and tries once
 * more with a fresh one.
 */
export async function startVerifiedAuth(request: VerifiedAuthRequest, device: VerifiedAuthDevice) {
  const hadKey = device.platform === 'ios' && Boolean(await device.appAttest?.storedKey())
  try {
    return await startOnce(request, device)
  } catch (error) {
    if (!(error instanceof VerifiedAuthFailed) || error.reason !== 'app_refused' || !hadKey) throw error
    await device.appAttest!.storeKey(null)
    return startOnce(request, device)
  }
}

export function resetPreparedPlayIntegrity() {
  preparedCloudProject = null
}
