import { useClientValue } from './useClientValue'
import type { SocialAuthProvider } from '../authConfig'
import { nativeBridgeVersion } from './nativeBridge'
import { posthog } from 'posthog-js'
import { NATIVE_AUTH_ENDINGS, type NativeAuthEnding } from '../contracts/nativeAuth'
import { nativeAppVersion, nativePlatform, NATIVE_EVENTS } from '../contracts/nativeBridge'

export type NativeAuthAction = 'link' | 'sign-in'

type NativeAuthRequest = {
  action: NativeAuthAction
  provider: SocialAuthProvider
  next: string
  requestSignUp?: boolean
}

/**
 * The server answers only a `verified` start, so an older shell must `update` and one whose device can't prove itself is
 * `unavailable`: both offer passwords alone. A verified shell keeps its providers whatever the server last said, since
 * the server can pause the check mid-session; `requestNativeAuth` reads its answer at the tap instead.
 */
type NativeAuthRoute = 'browser' | 'verified' | 'update' | 'unavailable'

export function nativeAuthRoute(): NativeAuthRoute {
  if (!hasNativeAuthBridge()) return 'browser'
  const capabilities = window.PraetoriumNative?.capabilities ?? []
  if (capabilities.includes('verified-auth')) return 'verified'
  return capabilities.includes('verified-auth-unsupported') ? 'unavailable' : 'update'
}

/** The route, as `browser` on the server and while hydrating so the first frame matches. */
export function useNativeAuthRoute() {
  return useClientValue(nativeAuthRoute, 'browser')
}

/** A verified shell's provider tap while the server doesn't verify its app, such as during a pause; its message is the page's. */
export class NativeAuthUnavailable extends Error {
  constructor() {
    super('Provider sign-in isn’t available in this app right now. Try again later, or sign in with your password.')
    this.name = 'NativeAuthUnavailable'
  }
}

export function hasNativeAuthBridge() {
  const version = nativeBridgeVersion()
  return typeof window !== 'undefined' && (version === 2 || version === 3) && Boolean(window.ReactNativeWebView)
}

type Asked = Pick<NativeAuthRequest, 'action' | 'provider'>

function captureEnding({ action, provider }: Asked, reason: NativeAuthEnding, code?: unknown) {
  posthog.capture('account_authentication_failed', {
    action,
    method: provider,
    native: true,
    verified: true,
    platform: nativePlatform(navigator.userAgent),
    app_version: nativeAppVersion(navigator.userAgent),
    reason,
    ...(typeof code === 'string' && /^[a-z_]{1,60}$/.test(code) ? { device_code: code } : {}),
  })
}

let stopListening: (() => void) | undefined

/** Once per request; a shell that never says so records nothing. */
function recordEnding(asked: Asked) {
  stopListening?.()
  const listen = (incoming: Event) => {
    const { reason, code } = ((incoming as CustomEvent<unknown>).detail ?? {}) as { reason?: unknown; code?: unknown }
    const ending = NATIVE_AUTH_ENDINGS.find((known) => known === reason)
    if (!ending) return
    stopListening?.()
    captureEnding(asked, ending, code)
  }
  window.addEventListener(NATIVE_EVENTS.authEnded, listen)
  stopListening = () => {
    window.removeEventListener(NATIVE_EVENTS.authEnded, listen)
    stopListening = undefined
  }
}

/**
 * `readVerifiedOnServer` is read fresh at the tap. A failed read rejects with its error and an unverified app with
 * `NativeAuthUnavailable`, so the page can say why. An aborted `signal`, or a shell the server can't answer, asks
 * nothing of the shell while still answering that it took the request.
 */
export async function requestNativeAuth(
  request: NativeAuthRequest,
  readVerifiedOnServer: () => Promise<boolean | undefined>,
  signal?: AbortSignal,
) {
  if (!hasNativeAuthBridge() || !window.ReactNativeWebView) return false
  if (nativeAuthRoute() !== 'verified') return true
  const verifiedOnServer = await readVerifiedOnServer()
  if (signal?.aborted) return true
  if (!verifiedOnServer) {
    captureEnding(request, 'app_check_unavailable')
    throw new NativeAuthUnavailable()
  }
  recordEnding(request)
  // The shell makes and keeps its own PKCE pair, and proves the start itself.
  window.ReactNativeWebView.postMessage(JSON.stringify({ version: 3, type: 'native-auth', protocol: 'verified', ...request }))
  return true
}
