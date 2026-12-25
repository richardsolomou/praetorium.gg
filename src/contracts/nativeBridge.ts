import type { PushPlatform } from '../core/notificationConfig'

/** The product token the native shell adds to its web view's user agent, the one sign of the app a server request carries. */
export const NATIVE_USER_AGENT_PRODUCT = 'PraetoriumNative'

const NATIVE_VERSION = new RegExp(`\\b${NATIVE_USER_AGENT_PRODUCT}/(\\d{1,4}(?:\\.\\d{1,4}){0,3})(?![\\w.])`)

/** The app version a user agent names, or `unknown`: any client can send any text there, so only a plain version passes. */
export function nativeAppVersion(userAgent: string | null | undefined) {
  return NATIVE_VERSION.exec(userAgent ?? '')?.[1] ?? 'unknown'
}

/**
 * The app a native sign-in request came from, by the user agent of its WebView or of the system browser it opened. Only
 * the two apps send these requests. Android's browser names Linux even when it asks for desktop sites, and no iOS user
 * agent does, so anything else is the iOS app, whose iPad browser presents as a Mac. Any app can send any user agent, so
 * this decides what the real apps are offered; only switching both off is a boundary.
 */
export function nativePlatform(userAgent: string | null): 'ios' | 'android' {
  return /\b(?:Android|Linux)\b/.test(userAgent ?? '') ? 'android' : 'ios'
}

/** The app update a shell runs, as the event properties that both the shell and the page it shows send. */
export type AppUpdate = { app_update: string; app_update_at: string }

/** Events the native shell dispatches on `window` for the web application. */
export const NATIVE_EVENTS = {
  appBack: 'praetorium-app-back',
  /** The app came back to the foreground; not a network change, which the page hears from the browser itself. */
  appResume: 'praetorium-native-app-resume',
  appSnapshot: 'praetorium-native-app-snapshot',
  /** A verified sign-in ended in the shell without a session, with the reason. */
  authEnded: 'praetorium-native-auth-ended',
  capabilities: 'praetorium-native-capabilities',
  exportWork: 'praetorium-native-export-work',
  localState: 'praetorium-native-local-state',
  navigate: 'praetorium-app-navigate',
  offline: 'praetorium-native-offline',
  push: 'praetorium-native-push',
} as const

export type NativeEvent = (typeof NATIVE_EVENTS)[keyof typeof NATIVE_EVENTS]

/** What the shell said about notifications on this device. */
export type NativePushAnswer =
  | { status: 'granted'; token: string; platform: PushPlatform }
  | { status: 'denied' | 'undetermined' | 'unavailable' }

/**
 * The feels a shell plays, one job each: `selection` a control taking a press, `light` a routine command taking, `success` a
 * moment that counts, `warning` something refused.
 */
export const HAPTICS = ['selection', 'light', 'success', 'warning'] as const

export type Haptic = (typeof HAPTICS)[number]
