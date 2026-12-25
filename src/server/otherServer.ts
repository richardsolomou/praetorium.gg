import { setTimeout as delay } from 'node:timers/promises'

/**
 * Nothing reaches a server that has not reported ready, so during a deploy an answer at the public address comes from
 * the server this one would replace; only one naming its revision counts, since anything at the edge may answer for a
 * dead server.
 */
export async function anotherServerAnswers({
  address = process.env.APP_URL,
  request = fetch,
  pause = () => delay(2_000),
}: { address?: string; request?: typeof fetch; pause?: () => Promise<unknown> } = {}) {
  for (let attempt = 0; attempt < 3; attempt++) {
    if (attempt) await pause()
    try {
      const response = await request(new URL('/api/health', address), { cache: 'no-store', signal: AbortSignal.timeout(5_000) })
      await response.body?.cancel()
      if (response.ok && response.headers.has('x-praetorium-revision')) return true
    } catch {}
  }
  return false
}
