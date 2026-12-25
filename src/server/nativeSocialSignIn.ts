import { NATIVE_USER_AGENT_PRODUCT } from '../contracts/nativeBridge'

const PLATFORMS = ['ios', 'android'] as const

export type NativePlatform = (typeof PLATFORMS)[number]

const isPlatform = (value: string): value is NativePlatform => (PLATFORMS as readonly string[]).includes(value)

/**
 * `NATIVE_SOCIAL_SIGN_IN_OFF` is `ios`, `android` or both, comma-separated; any other non-blank value switches both
 * off, since whoever set it meant to switch something off.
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

export function isNativeShellRequest(userAgent: string | null) {
  return (userAgent ?? '').includes(`${NATIVE_USER_AGENT_PRODUCT}/`)
}
