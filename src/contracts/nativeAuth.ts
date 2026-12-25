/** A PKCE verifier or challenge as native sign-in sends it: 32 random bytes, base64url without padding. */
export const PKCE_VALUE = /^[\w-]{43}$/

/** Query parameters that report a native sign-in's outcome to the page that resumes it. */
export const NATIVE_AUTH_SUCCESS_QUERY = '__native_auth'
export const NATIVE_AUTH_ERROR_QUERY = '__native_auth_error'

/**
 * Where a verified sign-in returns to the shell: an https page on this site that only the real app can receive, through
 * the iOS authentication session's https callback (with the `webcredentials` association) or an Android Auth Tab. The code
 * it carries collects nothing alone: the shell also needs the exchange the start gave it and its own verifier.
 */
export const NATIVE_AUTH_RETURN_PATH = '/native-auth/return'

/** The apps that prove a verified start: App Attest on iOS, Play Integrity on Android. */
export const NATIVE_AUTH_PLATFORMS = ['ios', 'android'] as const
export type NativeAuthPlatform = (typeof NATIVE_AUTH_PLATFORMS)[number]

/**
 * How a verified sign-in ended in the shell without a session, which it tells the page, whose event carries the same word:
 * the server refused the app, could not check it just now, or could not be reached; the device could not make a proof; the
 * browser would not open; the provider refused; the shell could not collect the answer; or the player closed it. Installed
 * shells keep sending these.
 */
export const NATIVE_AUTH_ENDINGS = [
  'app_refused',
  'app_check_unavailable',
  'network',
  'app_check_failed',
  'browser_failed',
  'provider_refused',
  'collect_failed',
  'cancelled',
] as const
export type NativeAuthEnding = (typeof NATIVE_AUTH_ENDINGS)[number]

/** What a verified start asks for, each field of which the app's attestation covers. */
export type VerifiedNativeAuthStart = {
  platform: NativeAuthPlatform
  /** The site's origin, so a proof made for one deployment never starts a sign-in on another. */
  origin: string
  nonce: string
  action: 'link' | 'sign-in'
  provider: string
  next: string
  requestSignUp: boolean
  challenge: string
}

/**
 * The exact text a verified start's attestation covers. The shell and the server each build it from the same fields, so a
 * proof made for one start, nonce or PKCE challenge never fits another. App Attest signs its SHA-256; Play Integrity's
 * request hash is the hex SHA-256 of it.
 */
export function verifiedNativeAuthClientData(start: VerifiedNativeAuthStart) {
  return JSON.stringify([
    'praetorium-native-auth',
    1,
    start.platform,
    start.origin,
    start.nonce,
    start.action,
    start.provider,
    start.next,
    start.requestSignUp,
    start.challenge,
  ])
}

/** Where a provider sign-in hands its answer back to the shell. `mobile/app.json` registers the scheme with both platforms. */
export const NATIVE_AUTH_CALLBACK_URL = 'praetorium://auth'
const callback = new URL(NATIVE_AUTH_CALLBACK_URL)

/**
 * Whether a link is the shell's sign-in callback, by its scheme and host. The shell routes a cold or warm link with this
 * alone, so a lookalike opens as an ordinary link and the callback, failed or not, always reaches sign-in.
 */
export function isNativeAuthCallback(value: string) {
  try {
    const url = new URL(value)
    return url.protocol === callback.protocol && url.hostname === callback.hostname
  } catch {
    return false
  }
}

/** The callback address the sign-in page sends the shell to: the exchange it may collect, or a failure. */
export function nativeAuthCallbackUrl(
  request: { action: string; next: string; provider: string; version: number },
  exchange?: { id?: string; token: string },
  challenge?: string,
) {
  const url = new URL(NATIVE_AUTH_CALLBACK_URL)
  url.searchParams.set('action', request.action)
  url.searchParams.set('next', request.next)
  url.searchParams.set('provider', request.provider)
  url.searchParams.set('version', String(request.version))
  if (challenge) url.searchParams.set('challenge', challenge)
  if (exchange) {
    url.searchParams.set('token', exchange.token)
    if (exchange.id) url.searchParams.set('id', exchange.id)
  } else url.searchParams.set('error', 'authentication_failed')
  return url.toString()
}
