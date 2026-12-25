import { randomUUID } from 'node:crypto'
import type { PostHog } from 'posthog-node'
import type { NativeAuthPlatform } from '../contracts/nativeAuth'

/** Play Integrity gave no verdict, which says nothing about the app. */
const NO_VERDICT = ['quota_spent', 'credential_refused', 'google_unreachable', 'decode_error'] as const
export type NoVerdict = (typeof NO_VERDICT)[number]

/** Why an app's proof of a start was refused: fixed words only, so an event or a log can carry one. */
export type NativeProofRefusal =
  | 'malformed_proof'
  /** App Attest: a key this server never registered, an assertion that doesn't hold, or one it already counted. */
  | 'unknown_key'
  | 'assertion_refused'
  | 'assertion_replayed'
  | NoVerdict
  /** Google answered that it can't read the token itself, which the next attempt replaces. */
  | 'unreadable_token'
  /** What Google's verdict says about the request, the device or the app. */
  | 'test_response'
  | 'wrong_package'
  | 'request_mismatch'
  | 'stale_verdict'
  | 'device_integrity'
  | 'certificate_mismatch'
  | 'not_evaluated'
  | 'not_from_play'

/** Only the exact word `verified` passes a proof, so an answer nobody planned for is a refusal. */
export type NativeProofOutcome = 'verified' | NativeProofRefusal

export type NativeSignInRefusal =
  | NativeProofRefusal
  | 'switched_off'
  | 'nonce_expired'
  | 'attestation_refused'
  | 'provider_cancelled'
  | 'provider_refused'
  | 'account_refused'
  | 'exchange_refused'
  /** Refused before the endpoint read the request. */
  | 'too_large'
  | 'rate_limited'
  | 'invalid_request'

const UNAVAILABLE: ReadonlySet<NativeSignInRefusal> = new Set([...NO_VERDICT, 'switched_off'])
const START_AGAIN: ReadonlySet<NativeSignInRefusal> = new Set(['nonce_expired', 'unreadable_token'])

/**
 * A 403 makes an iPhone replace its key, so it is kept for an app whose proof was judged; 503 means nothing could judge
 * it now, 409 that a new attempt could pass, and no answer says which check failed.
 */
export function refusalAnswer(reason: NativeSignInRefusal) {
  if (UNAVAILABLE.has(reason)) return { status: 'SERVICE_UNAVAILABLE', message: 'The app could not be checked just now' } as const
  if (START_AGAIN.has(reason)) return { status: 'CONFLICT', message: 'Start this sign-in again' } as const
  return { status: 'FORBIDDEN', message: 'The app could not be verified' } as const
}

export type NativeSignInProgress = { outcome: 'started' | 'verified' | 'succeeded' } | { outcome: 'refused'; reason: NativeSignInRefusal }

/** Never any of the token's text; its length is rounded up to a kilobyte. */
export type IntegrityTokenShape = { token_dots?: number; token_kilobytes?: number }

export const integrityTokenShape = (token: string | undefined): IntegrityTokenShape =>
  token ? { token_dots: token.split('.').length - 1, token_kilobytes: Math.ceil(token.length / 1024) } : {}

export type NativeSignInEvent = NativeSignInProgress & IntegrityTokenShape & { platform: NativeAuthPlatform; app_version: string }

export const providerRefusal = (error: unknown): NativeSignInRefusal =>
  error === 'access_denied' || error === 'user_cancelled_authorize' ? 'provider_cancelled' : 'provider_refused'

/** The app proves itself before anyone is signed in, so every event is anonymous. */
export const nativeSignInCapture = (posthog: Pick<PostHog, 'capture'>) => (event: NativeSignInEvent) =>
  posthog.capture({
    distinctId: `native_sign_in_${randomUUID()}`,
    event: 'native_sign_in_progressed',
    properties: { ...event, $process_person_profile: false },
  })
