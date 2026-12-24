import type { NativeAuthPlatform } from '../contracts/nativeAuth'

/** Why an app's proof of a start was refused: fixed words only, so an event or a log can carry one. */
export type NativeProofRefusal =
  /** The platform's proof is missing or isn't shaped like one. */
  | 'malformed_proof'
  /** App Attest: a key this server never registered, an assertion that doesn't hold, or one it already counted. */
  | 'unknown_key'
  | 'assertion_refused'
  | 'assertion_replayed'
  /** Play Integrity could not be asked: the day's quota, this server's Google credential, or Google itself. */
  | 'quota_spent'
  | 'credential_refused'
  | 'google_unreachable'
  | 'decode_error'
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

/** Refusals that say nothing about the app: asking again later can pass, so the shell hears a 503 and not a refusal. */
const PASSING_REFUSALS: ReadonlySet<NativeProofRefusal> = new Set(['quota_spent', 'google_unreachable'])
export const isPassingRefusal = (reason: NativeProofRefusal) => PASSING_REFUSALS.has(reason)

export type NativeSignInRefusal =
  | NativeProofRefusal
  | 'switched_off'
  | 'nonce_expired'
  | 'attestation_refused'
  | 'provider_cancelled'
  | 'provider_refused'
  | 'account_refused'
  | 'exchange_refused'

/**
 * How far a verified native sign-in got, for `native_sign_in_progressed`: `started` when the app asked for a nonce,
 * `verified` when its proof passed, `succeeded` when it confirmed it collected the answer, or `refused` and why.
 */
export type NativeSignInProgress = { outcome: 'started' | 'verified' | 'succeeded' } | { outcome: 'refused'; reason: NativeSignInRefusal }

export type NativeSignInEvent = NativeSignInProgress & { platform: NativeAuthPlatform; app_version: string }

/** The refusal a provider's answer names, from the `error` a callback carried instead of a code. */
export const providerRefusal = (error: unknown): NativeSignInRefusal =>
  error === 'access_denied' || error === 'user_cancelled_authorize' ? 'provider_cancelled' : 'provider_refused'
