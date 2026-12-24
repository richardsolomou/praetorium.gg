import { z } from 'zod'
import { NATIVE_AUTH_PLATFORMS } from '../contracts/nativeAuth'
import { nativeAppVersion } from '../contracts/nativeBridge'
import { boundedBody } from './boundedBody'
import { clientAddress } from './crawlerRequests'
import type { NativeSignInEvent, NativeSignInRefusal } from './nativeSignInProgress'
import { fixedWindowLimit } from './rateLimit'

/** The longest Play Integrity token a verified start takes. Google documents no size; its documented format makes about 2 KB. */
export const INTEGRITY_TOKEN_MAX = 16 * 1024
const NATIVE_AUTH_PATH = '/api/auth/native-auth-token/'
const NATIVE_AUTH_BYTES = 8 * 1024
const VERIFIED_STEP = new RegExp(`^${NATIVE_AUTH_PATH}verified/(nonce|key|start)$`)

function bodyLimit(pathname: string) {
  if (!pathname.startsWith(NATIVE_AUTH_PATH)) return 1024 * 1024
  return pathname === `${NATIVE_AUTH_PATH}verified/start` ? NATIVE_AUTH_BYTES + INTEGRITY_TOKEN_MAX : NATIVE_AUTH_BYTES
}

/** Better Auth parses POST bodies before running endpoint middleware, so the size bound comes first. */
export async function authPostRequest(request: Request) {
  const body = await boundedBody(request, bodyLimit(new URL(request.url).pathname))
  return body && new Request(request.url, { method: 'POST', headers: request.headers, body, signal: request.signal })
}

/** The answers a verified step's endpoint leaves no event for, mostly because it never ran. */
const UNREPORTED: Record<number, NativeSignInRefusal | undefined> = { 400: 'invalid_request', 413: 'too_large', 429: 'rate_limited' }
/** Any client can earn these answers without limit, so each address reports each reason at most once a minute. */
const alreadyReported = fixedWindowLimit('already reported', 1)

const platformBody = z.object({ platform: z.enum(NATIVE_AUTH_PLATFORMS) })

/** The app a step came from: only an iPhone registers a key, and only Android's token can outgrow a start's limit. */
async function stepPlatform(step: string, body: Request | null) {
  if (step === 'key') return 'ios'
  if (!body) return step === 'start' ? 'android' : undefined
  return platformBody.safeParse(await body.json().catch(() => null)).data?.platform
}

/**
 * Answers a POST under `/api/auth/`. A verified sign-in step that is refused before its endpoint runs, for its size, its
 * rate or its fields, is reported here, so a sign-in never stops without a reason.
 */
export async function answerAuthPost(
  request: Request,
  answer: (request: Request) => Promise<Response>,
  progressed: (event: NativeSignInEvent) => void,
) {
  const step = VERIFIED_STEP.exec(new URL(request.url).pathname)?.[1]
  const bounded = await authPostRequest(request)
  const sent = step && bounded ? bounded.clone() : null
  const response = bounded ? await answer(bounded) : new Response('Payload too large', { status: 413 })
  const reason = UNREPORTED[response.status]
  if (!step || !reason) return response
  const platform = await stepPlatform(step, sent)
  if (platform && !alreadyReported(`${reason}:${clientAddress(request) ?? 'unknown'}`)) {
    progressed({ outcome: 'refused', reason, platform, app_version: nativeAppVersion(request.headers.get('user-agent')) })
  }
  return response
}
