import { setTimeout as delay } from 'node:timers/promises'

type Flattening = {
  usersWithRosterVariants(after: string): Promise<string[]>
  flattenRosterVariants(userId: string, now: number): Promise<{ lists: number; tagged: number; untagged: number }>
}

/**
 * Makes every player's variants lists of their own, one player per transaction, and says how many lists changed. A player
 * flattened already is not found again, so a second run changes nothing.
 */
export async function flattenAllRosterVariants(repository: Flattening, now: () => number = Date.now) {
  const totals = { players: 0, lists: 0, tagged: 0, untagged: 0 }
  for (let after = ''; ;) {
    const players = await repository.usersWithRosterVariants(after)
    for (const userId of players) {
      const { lists, tagged, untagged } = await repository.flattenRosterVariants(userId, now())
      totals.players++
      totals.lists += lists
      totals.tagged += tagged
      totals.untagged += untagged
    }
    const last = players.at(-1)
    if (last === undefined) return totals
    after = last
  }
}

/** Answers in a row that must all come from this server's release before no other is taken to serve. */
const ANSWERS_IN_A_ROW = 5
/** How long the replaced server may still finish requests it took after it stopped answering. */
const GRACE_MS = 2 * 60_000
/** A start that never sees itself serve leaves the flatten to the next start. */
const GIVE_UP_MS = 30 * 60_000

/**
 * True once the public address has answered with this server's release several times in a row, and the grace for the
 * replaced server's last requests has passed; false when that never happens. An older release still serving writes
 * variants this release can't see, so the flatten waits for it to stop. With no public address or no release to compare,
 * as on a dev stack or in tests, no other server is looked for.
 */
export async function onlyThisReleaseServes({
  address = process.env.APP_URL,
  revision = process.env.GITHUB_SHA?.trim(),
  request = fetch,
  pause = (ms: number) => delay(ms, undefined, { ref: false }),
  clock = Date.now,
}: {
  address?: string
  revision?: string
  request?: typeof fetch
  pause?: (ms: number) => Promise<unknown>
  clock?: () => number
} = {}) {
  if (!address || !revision) return true
  const until = clock() + GIVE_UP_MS
  for (let own = 0; own < ANSWERS_IN_A_ROW;) {
    if (clock() > until) return false
    try {
      const response = await request(new URL('/api/health', address), { cache: 'no-store', signal: AbortSignal.timeout(5_000) })
      await response.body?.cancel()
      own = response.ok && response.headers.get('x-praetorium-revision') === revision ? own + 1 : 0
    } catch {
      own = 0
    }
    await pause(2_000)
  }
  await pause(GRACE_MS)
  return true
}
