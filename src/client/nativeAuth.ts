import { useClientValue } from './useClientValue'
import type { SocialAuthProvider } from '../authConfig'
import { nativeBridgeVersion } from './nativeBridge'

export type NativeAuthAction = 'link' | 'sign-in'

type NativeAuthRequest = {
  action: NativeAuthAction
  provider: SocialAuthProvider
  next: string
  requestSignUp?: boolean
}

/**
 * How this page signs in with a provider: in the `browser` it starts the provider here, and a `verified` shell proves
 * itself and receives the answer over https. The server answers no other start, so a shell from before the verified
 * one must `update`, and a shell whose device can't prove itself is `unavailable`: both offer passwords alone.
 *
 * A verified shell keeps its providers whatever the server last said, since the server can switch the check off for a
 * while and back on during one session. `requestNativeAuth` reads the server's answer at the tap instead.
 */
export type NativeAuthRoute = 'browser' | 'verified' | 'update' | 'unavailable'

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

export function canUseGithubAuth() {
  return !hasNativeAuthBridge() || (nativeBridgeVersion() === 3 && window.PraetoriumNative?.capabilities?.includes('github-auth') === true)
}

export function useGithubAuthAvailability() {
  return useClientValue(canUseGithubAuth, true)
}

/**
 * Asks the native shell to sign in with a provider. `readVerifiedOnServer` reads `signInOptions`' `verifiedNative` fresh
 * at the tap, so a shell that can prove itself never acts on an answer that is pending or stale. In a shell the server
 * can't answer it does nothing, since the page offers that shell no provider. When the read fails, this rejects with its
 * error, and when the server doesn't verify the app now, with `NativeAuthUnavailable`; either way it asks the shell for
 * nothing, so the page says why and the player can try again. Once `signal` aborts, such as when the player turns to
 * their password while the read is pending, it also asks the shell for nothing, and still answers that the shell took
 * the request.
 */
export async function requestNativeAuth(
  request: NativeAuthRequest,
  readVerifiedOnServer: () => Promise<boolean | undefined> = async () => false,
  signal?: AbortSignal,
) {
  if (!hasNativeAuthBridge() || !window.ReactNativeWebView) return false
  if (nativeAuthRoute() !== 'verified') return true
  const verifiedOnServer = await readVerifiedOnServer()
  if (signal?.aborted) return true
  if (!verifiedOnServer) throw new NativeAuthUnavailable()
  // The shell makes and keeps its own PKCE pair, and proves the start itself.
  window.ReactNativeWebView.postMessage(JSON.stringify({ version: 3, type: 'native-auth', protocol: 'verified', ...request }))
  return true
}
