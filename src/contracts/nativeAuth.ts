/** A PKCE verifier or challenge as native sign-in sends it: 32 random bytes, base64url without padding. */
export const PKCE_VALUE = /^[\w-]{43}$/

/** Query parameters that report a native sign-in's outcome to the page that resumes it. */
export const NATIVE_AUTH_SUCCESS_QUERY = '__native_auth'
export const NATIVE_AUTH_ERROR_QUERY = '__native_auth_error'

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
