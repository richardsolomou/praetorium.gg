import { expect, it } from 'vitest'
import { answerAuthPost, authPostRequest, INTEGRITY_TOKEN_MAX } from './authPostRequest'
import type { NativeSignInEvent } from './nativeSignInProgress'

it.each([
  ['/api/auth/native-auth-token/start', 8192],
  ['/api/auth/native-auth-token/exchange', 8192],
  ['/api/auth/native-auth-token/verified/key', 8192],
  ['/api/auth/native-auth-token/verified/start', 8192 + INTEGRITY_TOKEN_MAX],
  ['/api/auth/sign-up/email', 1024 * 1024],
])('bounds the body before parsing %s', async (path, limit) => {
  const request = new Request(new URL(path, 'https://praetorium.gg'), { method: 'POST', body: new Uint8Array(limit + 1) })
  expect(await authPostRequest(request)).toBeNull()
})

/** Posts one verified step whose endpoint answers `status`, and returns the answer with what was reported. */
async function post(step: string, status: number, options: { address: string; body?: string }) {
  const events: NativeSignInEvent[] = []
  const request = new Request(`https://praetorium.gg/api/auth/${step}`, {
    method: 'POST',
    headers: { 'user-agent': 'PraetoriumNative/1.6.3', 'x-forwarded-for': options.address },
    body: options.body ?? JSON.stringify({ platform: 'android' }),
  })
  const response = await answerAuthPost(
    request,
    async () => new Response(null, { status }),
    (event) => events.push(event),
  )
  return { status: response.status, events }
}

const huge = 'x'.repeat(64 * 1024)
it.each([
  { step: 'nonce', status: 429, body: undefined, platform: 'android', reason: 'rate_limited' },
  { step: 'start', status: 400, body: undefined, platform: 'android', reason: 'invalid_request' },
  // A key names no platform, since only the iPhone app registers one.
  { step: 'key', status: 429, body: '{}', platform: 'ios', reason: 'rate_limited' },
  { step: 'start', status: 413, body: huge, platform: 'android', reason: 'too_large' },
  { step: 'key', status: 413, body: huge, platform: 'ios', reason: 'too_large' },
])('reports a $step answered with $status as $reason', async ({ step, status, body, platform, reason }) => {
  expect(await post(`native-auth-token/verified/${step}`, status, { address: `${step}-${status}`, body })).toEqual({
    status,
    events: [{ outcome: 'refused', reason, platform, app_version: '1.6.3' }],
  })
})

it('reports each reason once a minute from one address, however often it is refused', async () => {
  const refused = async (status: number, address: string) =>
    (await post('native-auth-token/verified/start', status, { address })).events.length
  expect([await refused(429, 'one'), await refused(429, 'one'), await refused(400, 'one'), await refused(429, 'two')]).toEqual([1, 0, 1, 1])
})

it.each([
  { what: 'a refusal its endpoint reports', step: 'native-auth-token/verified/start', status: 409, body: undefined },
  { what: 'a body that names no app', step: 'native-auth-token/verified/start', status: 400, body: 'not json' },
  { what: 'any other sign-in', step: 'sign-in/email', status: 429, body: undefined },
])('leaves out $what', async ({ step, status, body }) => {
  expect(await post(step, status, { address: 'left-out', body })).toEqual({ status, events: [] })
})
