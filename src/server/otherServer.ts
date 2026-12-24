import { setTimeout as delay } from 'node:timers/promises'

/**
 * Whether another server answers this instance's public address. Nothing reaches a server that has not reported ready,
 * so during a deploy an answer there comes from the one it would replace. After a restart with no other server there is
 * none. Only an answer naming its revision counts, as each release's does: anything at the edge may answer for a dead
 * server. It asks more than once, since a server busy with a burst of pages can miss a single request.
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
    } catch {
      // No answer this time, or no address to ask.
    }
  }
  return false
}
