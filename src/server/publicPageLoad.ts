import { getSessionCookie } from 'better-auth/cookies'
import { constantTimeEqual, makeSignature } from 'better-auth/crypto'

/**
 * Rendering is CPU work on the one request thread, so without a cap a crawler asking for hundreds of uncached pages
 * queues every player and the health check behind it.
 */
const RENDERS_AT_ONCE = 8

/**
 * Answers a retryable 503 over the limit; only public reads without a signed session cookie come here, so players are
 * never turned away.
 */
export function publicPageLoad(limit = RENDERS_AT_ONCE) {
  let running = 0
  return async <T>(render: () => T | Promise<T>): Promise<Awaited<T> | Response> => {
    if (running >= limit) return new Response('Busy', { status: 503, headers: { 'Cache-Control': 'no-store', 'Retry-After': '30' } })
    running += 1
    try {
      return await render()
    } finally {
      running -= 1
    }
  }
}

/**
 * Checks the signature as Better Auth's `getSignedCookie` does (`<token>.<HMAC-SHA256>`) without a session lookup, so a
 * made-up cookie cannot skip the limit and the check costs no database read; a revoked session's cookie still passes.
 */
export async function signedSessionCookie(request: Request, secret: string) {
  const value = secret ? getSessionCookie(request) : null
  const dot = value?.lastIndexOf('.') ?? -1
  if (!value || dot < 1) return false
  return constantTimeEqual(await makeSignature(value.slice(0, dot), secret), value.slice(dot + 1))
}
