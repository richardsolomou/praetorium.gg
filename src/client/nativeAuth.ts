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
 * one must `update`, and a verified shell the server can't verify, or whose device can't prove itself, is `unavailable`:
 * both offer passwords alone.
 */
export type NativeAuthRoute = 'browser' | 'verified' | 'update' | 'unavailable'

export function nativeAuthRoute(verifiedOnServer: boolean | undefined): NativeAuthRoute {
  if (!hasNativeAuthBridge()) return 'browser'
  const capabilities = window.PraetoriumNative?.capabilities ?? []
  if (capabilities.includes('verified-auth')) return verifiedOnServer ? 'verified' : 'unavailable'
  return capabilities.includes('verified-auth-unsupported') ? 'unavailable' : 'update'
}

/** The route, as `browser` on the server and while hydrating so the first frame matches. */
export function useNativeAuthRoute(verifiedOnServer: boolean | undefined) {
  return useClientValue(() => nativeAuthRoute(verifiedOnServer), 'browser')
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
 * error and asks the shell for nothing, so the page offers a retry.
 */
export async function requestNativeAuth(
  request: NativeAuthRequest,
  readVerifiedOnServer: () => Promise<boolean | undefined> = async () => false,
) {
  if (!hasNativeAuthBridge() || !window.ReactNativeWebView) return false
  const provable = window.PraetoriumNative?.capabilities?.includes('verified-auth') === true
  const verifiedOnServer = provable ? await readVerifiedOnServer() : false
  if (nativeAuthRoute(verifiedOnServer) === 'verified') {
    // The shell makes and keeps its own PKCE pair, and proves the start itself.
    window.ReactNativeWebView.postMessage(JSON.stringify({ version: 3, type: 'native-auth', protocol: 'verified', ...request }))
  }
  return true
}
