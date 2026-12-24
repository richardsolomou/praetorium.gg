import { randomUUID } from 'node:crypto'
import type { PostHog } from 'posthog-node'
import type { NativeAuthPlatform } from '../contracts/nativeAuth'

/**
 * Play Integrity gave no verdict: the day's quota is spent, Google refused this server's own credential or can't be
 * reached, or its answer can't be read. None of them says anything about the app, so the shell hears a 503 and never
 * tells the player that their copy is the problem.
 */
const NO_VERDICT = ['quota_spent', 'credential_refused', 'google_unreachable', 'decode_error'] as const
export type NoVerdict = (typeof NO_VERDICT)[number]

/** Why an app's proof of a start was refused: fixed words only, so an event or a log can carry one. */
export type NativeProofRefusal =
  /** The platform's proof is missing or isn't shaped like one. */
  | 'malformed_proof'
  /** App Attest: a key this server never registered, an assertion that doesn't hold, or one it already counted. */
  | 'unknown_key'
  | 'assertion_refused'
  | 'assertion_replayed'
  | NoVerdict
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

export const hasNoVerdict = (reason: NativeProofRefusal) => (NO_VERDICT as readonly string[]).includes(reason)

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

/** Sends each step to PostHog. The app proves itself before anyone is signed in, so every event is anonymous. */
export const nativeSignInCapture = (posthog: Pick<PostHog, 'capture'>) => (event: NativeSignInEvent) =>
  posthog.capture({
    distinctId: `native_sign_in_${randomUUID()}`,
    event: 'native_sign_in_progressed',
    properties: { ...event, $process_person_profile: false },
  })
