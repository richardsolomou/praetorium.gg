import type { PushPlatform } from '../core/notificationConfig'

/**
 * The native shell adds this to its web view's user agent, the one sign of the app a server request
 * carries.
 */
export const NATIVE_USER_AGENT_PRODUCT = 'PraetoriumNative'

const NATIVE_VERSION = new RegExp(`\\b${NATIVE_USER_AGENT_PRODUCT}/(\\d{1,4}(?:\\.\\d{1,4}){0,3})(?![\\w.])`)

/** `unknown` for anything but a plain version, as any client can send any text there. */
export function nativeAppVersion(userAgent: string | null | undefined) {
  return NATIVE_VERSION.exec(userAgent ?? '')?.[1] ?? 'unknown'
}

/**
 * Android's browser names Linux even when it asks for desktop sites, and no iOS user agent does, so
 * anything else is the iOS app, whose iPad browser presents as a Mac; any app can send any user
 * agent, so this decides only what the real apps are offered and is no boundary.
 */
export function nativePlatform(userAgent: string | null): 'ios' | 'android' {
  return /\b(?:Android|Linux)\b/.test(userAgent ?? '') ? 'android' : 'ios'
}

/** Event properties both the shell and the page it shows send. */
export type AppUpdate = { app_update: string; app_update_at: string }

/** Dispatched on `window` by the native shell. */
export const NATIVE_EVENTS = {
  appBack: 'praetorium-app-back',
  /**
   * The app came back to the foreground; not a network change, which the page hears from the
   * browser itself.
   */
  appResume: 'praetorium-native-app-resume',
  appSnapshot: 'praetorium-native-app-snapshot',
  /** A verified sign-in ended in the shell without a session, with the reason. */
  authEnded: 'praetorium-native-auth-ended',
  capabilities: 'praetorium-native-capabilities',
  exportWork: 'praetorium-native-export-work',
  localState: 'praetorium-native-local-state',
  menu: 'praetorium-native-menu',
  navigate: 'praetorium-app-navigate',
  offline: 'praetorium-native-offline',
  push: 'praetorium-native-push',
} as const

export type NativeEvent = (typeof NATIVE_EVENTS)[keyof typeof NATIVE_EVENTS]

export type NativePushAnswer =
  | { status: 'granted'; token: string; platform: PushPlatform }
  | { status: 'denied' | 'undetermined' | 'unavailable' }

/**
 * One job each: `selection` a control taking a press, `light` a routine command taking, `success` a
 * moment that counts, `warning` something refused.
 */
export const HAPTICS = ['selection', 'light', 'success', 'warning'] as const

export type Haptic = (typeof HAPTICS)[number]
