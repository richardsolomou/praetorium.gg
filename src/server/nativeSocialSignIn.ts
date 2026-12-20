import { NATIVE_USER_AGENT_PRODUCT } from '../contracts/nativeBridge'

const PLATFORMS = ['ios', 'android'] as const

export type NativePlatform = (typeof PLATFORMS)[number]

const isPlatform = (value: string): value is NativePlatform => (PLATFORMS as readonly string[]).includes(value)

/**
 * The apps that may not sign in with a provider through the system browser, from `NATIVE_SOCIAL_SIGN_IN_OFF`: `ios`,
 * `android` or both, comma-separated; unset or blank switches nothing off. Any other value it cannot read, one that names
 * no app included, switches both off, since whoever set it meant to switch something off, and leaving native sign-in on
 * is the outcome they were avoiding.
 */
export function nativeSocialSignInOff(value: string | undefined): ReadonlySet<NativePlatform> {
  if (!value?.trim()) return new Set()
  const entries = value
    .split(',')
    .map((entry) => entry.trim().toLowerCase())
    .filter(Boolean)
  if (entries.length > 0 && entries.every(isPlatform)) return new Set(entries)
  console.error({ event: 'native_social_sign_in_off_unreadable', value, off: PLATFORMS })
  return new Set(PLATFORMS)
}

/**
 * The app a native sign-in request came from, by the user agent of its WebView or of the system browser it opened. Only
 * the two apps send these requests. Android's browser names Linux even when it asks for desktop sites, and no iOS user
 * agent does, so anything else is the iOS app, whose iPad browser presents as a Mac. Any app can send any user agent, so
 * this decides what the real apps are offered; only switching both off is a boundary.
 */
export function nativePlatform(userAgent: string | null): NativePlatform {
  return /\b(?:Android|Linux)\b/.test(userAgent ?? '') ? 'android' : 'ios'
}

/** Whether the native app's WebView sent this request, by the product token it adds to the user agent. */
export function isNativeShellRequest(userAgent: string | null) {
  return (userAgent ?? '').includes(`${NATIVE_USER_AGENT_PRODUCT}/`)
}
