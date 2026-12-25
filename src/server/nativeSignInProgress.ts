import { randomUUID } from 'node:crypto'
import type { PostHog } from 'posthog-node'
import type { NativeAuthPlatform } from '../contracts/nativeAuth'

/**
 * Play Integrity gave no verdict: the day's quota is spent, Google refused this server's own credential or can't be
 * reached, or its answer can't be read. None of them says anything about the app.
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
  /** Answered before the endpoint read the request: a body over its limit, a spent rate limit, or fields it doesn't take. */
  | 'too_large'
  | 'rate_limited'
  | 'invalid_request'

const UNAVAILABLE: ReadonlySet<NativeSignInRefusal> = new Set([...NO_VERDICT, 'switched_off'])
const START_AGAIN: ReadonlySet<NativeSignInRefusal> = new Set(['nonce_expired', 'unreadable_token'])

/**
 * What a refused step answers. The shell words each status, and a 403 also makes an iPhone replace its key, so that one is
 * kept for an app whose proof was judged: 503 when nothing could judge it now, and 409 when a new attempt could pass, which
 * every shell words as "try again". No answer says which check failed.
 */
export function refusalAnswer(reason: NativeSignInRefusal) {
  if (UNAVAILABLE.has(reason)) return { status: 'SERVICE_UNAVAILABLE', message: 'The app could not be checked just now' } as const
  if (START_AGAIN.has(reason)) return { status: 'CONFLICT', message: 'Start this sign-in again' } as const
  return { status: 'FORBIDDEN', message: 'The app could not be verified' } as const
}

/**
 * How far a verified native sign-in got, for `native_sign_in_progressed`: `started` when the app asked for a nonce,
 * `verified` when its proof passed, `succeeded` when it confirmed it collected the answer, or `refused` and why.
 */
export type NativeSignInProgress = { outcome: 'started' | 'verified' | 'succeeded' } | { outcome: 'refused'; reason: NativeSignInRefusal }

/** What an event may say of a Play Integrity token: its dots and its length, rounded up to a kilobyte, never any of its text. */
export type IntegrityTokenShape = { token_dots?: number; token_kilobytes?: number }

export const integrityTokenShape = (token: string | undefined): IntegrityTokenShape =>
  token ? { token_dots: token.split('.').length - 1, token_kilobytes: Math.ceil(token.length / 1024) } : {}

export type NativeSignInEvent = NativeSignInProgress & IntegrityTokenShape & { platform: NativeAuthPlatform; app_version: string }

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
