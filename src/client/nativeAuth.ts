import { useClientValue } from './useClientValue'
import type { SocialAuthProvider } from '../authConfig'
import { nativeBridgeVersion } from './nativeBridge'
import { posthog } from 'posthog-js'
import { NATIVE_AUTH_ENDINGS, type NativeAuthEnding } from '../contracts/nativeAuth'
import { nativeAppVersion, NATIVE_EVENTS } from '../contracts/nativeBridge'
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
 * How this page signs in with a provider: in the `browser` it starts the provider here, a `verified` shell proves itself
 * and receives the answer over https, and any other shell uses the `custom-scheme` hand-back through `/native-auth`.
 * Until the cutover, a shell that can prove itself still takes the custom scheme while the server can't verify its app,
 * and so does one on a device that can't prove itself, so a new build never loses provider sign-in.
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
 * Every released shell drops a link request without a `sessionToken` of 16 or more characters and copies it into the
 * address it opens. Nothing reads it since a link carries the provider's proof instead, so it is never a secret.
 */
const LINK_SESSION_PLACEHOLDER = 'not-a-session-token'

/** The `reason` on `account_authentication_failed` for each way a verified sign-in ends in the shell. */
const ENDING_REASONS: Record<NativeAuthEnding, string> = {
  refused: 'app_refused',
  unavailable: 'app_check_unavailable',
  network: 'network',
  device: 'app_check_failed',
  provider: 'provider_refused',
  cancelled: 'cancelled',
}

let stopListening: (() => void) | undefined

/** Records why a verified sign-in ended in the shell, once per request; a shell that never says so records nothing. */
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
      platform: /\bAndroid\b/.test(navigator.userAgent) ? 'android' : 'ios',
      app_version: nativeAppVersion(navigator.userAgent),
      reason: ENDING_REASONS[ending],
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
 * Asks the native shell to sign in with a provider. `readVerifiedOnServer` reads `signInOptions`' `verifiedNative` fresh
 * at the tap, so a shell that can prove itself takes the custom scheme only on the server's own answer that it can't
 * verify the app, never on one that is pending or stale. When that read fails, this rejects with its error and asks the
 * shell for nothing, so the page offers a retry. Once `signal` aborts, such as when the player turns to their password
 * while the read is pending, it also asks the shell for nothing, and still answers that the shell took the request.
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
 * Where the provider takes what the native shell asked for. This browser is never signed in to Praetorium: the
 * provider's answer is kept for the shell, which alone holds the verifier that collects it.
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
