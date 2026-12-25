import { useClientValue } from './useClientValue'
import type { SocialAuthProvider } from '../authConfig'
import { nativeBridgeVersion } from './nativeBridge'
import { posthog } from 'posthog-js'
import { NATIVE_AUTH_ENDINGS } from '../contracts/nativeAuth'
import { nativeAppVersion, nativePlatform, NATIVE_EVENTS } from '../contracts/nativeBridge'
import { toBase64Url } from '../core/base64'

export type NativeAuthAction = 'link' | 'sign-in'

type NativeAuthRequest = {
  version: 2 | 3
  type: 'native-auth'
  action: NativeAuthAction
  provider: SocialAuthProvider
  next: string
  requestSignUp?: boolean
  sessionToken?: string
  challenge: string
  verifier: string
}

/**
 * `custom-scheme` is the hand-back through `/native-auth`, kept until the cutover for shells or servers that can't do
 * the verified flow so no build loses provider sign-in.
 */
export type NativeAuthRoute = 'browser' | 'verified' | 'custom-scheme'

export function nativeAuthRoute(verifiedOnServer: boolean | undefined): NativeAuthRoute {
  if (!hasNativeAuthBridge()) return 'browser'
  const capabilities = window.PraetoriumNative?.capabilities ?? []
  return capabilities.includes('verified-auth') && verifiedOnServer ? 'verified' : 'custom-scheme'
}

export function hasNativeAuthBridge() {
  const version = nativeBridgeVersion()
  return typeof window !== 'undefined' && (version === 2 || version === 3) && Boolean(window.ReactNativeWebView)
}

export function canUseGithubAuth() {
  return !hasNativeAuthBridge() || (nativeBridgeVersion() === 3 && window.PraetoriumNative?.capabilities?.includes('github-auth') === true)
}

export function useGithubAuthAvailability() {
  return useClientValue(canUseGithubAuth, true)
}

async function nativeAuthProof() {
  const bytes = crypto.getRandomValues(new Uint8Array(32))
  const verifier = toBase64Url(bytes)
  const challenge = toBase64Url(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))))
  return { challenge, verifier }
}

/**
 * Released shells drop a link request without a `sessionToken` of 16 or more characters and copy it into the address
 * they open, so this must never be a secret.
 */
const LINK_SESSION_PLACEHOLDER = 'not-a-session-token'

let stopListening: (() => void) | undefined

/** Once per request; a shell that never says so records nothing. */
function recordEnding({ action, provider }: Pick<NativeAuthRequest, 'action' | 'provider'>) {
  stopListening?.()
  const listen = (incoming: Event) => {
    const { reason, code } = ((incoming as CustomEvent<unknown>).detail ?? {}) as { reason?: unknown; code?: unknown }
    const ending = NATIVE_AUTH_ENDINGS.find((known) => known === reason)
    if (!ending) return
    stopListening?.()
    posthog.capture('account_authentication_failed', {
      action,
      method: provider,
      native: true,
      verified: true,
      platform: nativePlatform(navigator.userAgent),
      app_version: nativeAppVersion(navigator.userAgent),
      reason: ending,
      ...(typeof code === 'string' && /^[a-z_]{1,60}$/.test(code) ? { device_code: code } : {}),
    })
  }
  window.addEventListener(NATIVE_EVENTS.authEnded, listen)
  stopListening = () => {
    window.removeEventListener(NATIVE_EVENTS.authEnded, listen)
    stopListening = undefined
  }
}

/**
 * `readVerifiedOnServer` is read fresh at the tap, so a capable shell takes the custom scheme only on the server's own
 * answer; a failed read rejects and an aborted `signal` asks nothing of the shell while still answering that it took
 * the request.
 */
export async function requestNativeAuth(
  request: Omit<NativeAuthRequest, 'challenge' | 'sessionToken' | 'type' | 'verifier' | 'version'>,
  readVerifiedOnServer: () => Promise<boolean | undefined> = async () => false,
  signal?: AbortSignal,
) {
  if (!hasNativeAuthBridge() || !window.ReactNativeWebView) return false
  const provable = window.PraetoriumNative?.capabilities?.includes('verified-auth') === true
  const verifiedOnServer = provable ? await readVerifiedOnServer() : false
  if (signal?.aborted) return true
  if (nativeAuthRoute(verifiedOnServer) === 'verified') {
    recordEnding(request)
    // The shell makes and keeps its own PKCE pair, and proves the start itself.
    window.ReactNativeWebView.postMessage(JSON.stringify({ version: 3, type: 'native-auth', protocol: 'verified', ...request }))
    return true
  }
  const version = window.PraetoriumNative!.bridgeVersion as NativeAuthRequest['version']
  const proof = await nativeAuthProof()
  if (signal?.aborted) return true
  const sessionToken = request.action === 'link' ? LINK_SESSION_PLACEHOLDER : undefined
  window.ReactNativeWebView.postMessage(
    JSON.stringify({ version, type: 'native-auth', ...request, sessionToken, ...proof } satisfies NativeAuthRequest),
  )
  return true
}

/**
 * This browser is never signed in: the answer is kept for the shell, which alone holds the verifier that collects it.
 */
export function startNativeAuth(request: {
  action: NativeAuthAction
  bridge: 2 | 3
  challenge: string
  provider: SocialAuthProvider
  next: string
  requestSignUp?: boolean
}) {
  return fetch('/api/auth/native-auth-token/start', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(request),
  }).then(async (response) => (response.ok ? ((await response.json()) as { url: string }).url : null))
}
