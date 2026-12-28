import { setTimeout as delay } from 'node:timers/promises'
import { reportServerFailure } from './serverTelemetry'

type Flattening = {
  usersWithRosterVariants(after: string): Promise<string[]>
  flattenRosterVariants(userId: string, now: number): Promise<{ lists: number; tagged: number; untagged: number }>
}

/** Passes over every player in one run, so a player whose flatten failed is tried again without holding up the others. */
const PASSES = 3

/**
 * Makes every player's variants lists of their own, one player per transaction, a pass at a time until a fresh pass finds
 * nobody left. A player whose flatten fails is passed over and tried again by the next pass, which also finds a variant an
 * older writer added behind the last; after a few passes the run ends, saying how many failed in the last.
 */
export async function flattenAllRosterVariants(repository: Flattening, now: () => number = Date.now, passes = PASSES) {
  const totals = { players: 0, lists: 0, tagged: 0, untagged: 0 }
  let failures = new Map<string, unknown>()
  for (let pass = 0; pass < passes; pass++) {
    failures = new Map()
    let found = 0
    for (let after = ''; ;) {
      const players = await repository.usersWithRosterVariants(after)
      for (const userId of players) {
        found++
        try {
          const { lists, tagged, untagged } = await repository.flattenRosterVariants(userId, now())
          totals.players++
          totals.lists += lists
          totals.tagged += tagged
          totals.untagged += untagged
        } catch (error) {
          failures.set(userId, error)
        }
      }
      const last = players.at(-1)
      if (last === undefined) break
      after = last
    }
    if (!found) return { ...totals, done: true, failed: 0, error: undefined }
  }
  return { ...totals, done: false, failed: failures.size, error: failures.values().next().value }
}

/**
 * The flatten as a job run at start and each hour after, one run at a time, until a run ends with nobody left. Every run
 * says what it changed, nothing included, and players still failing are reported each time.
 */
export function rosterVariantsFlattenJob(
  repository: Flattening,
  {
    servesAlone = () => onlyThisReleaseServes(),
    report = reportServerFailure,
    log = (record: Record<string, unknown>) => console.info(record),
  }: {
    servesAlone?: () => Promise<boolean>
    report?: typeof reportServerFailure
    log?: (record: Record<string, unknown>) => void
  } = {},
) {
  // An older release seen gone stays gone, so later runs don't wait for it again.
  let alone = false
  let finished = false
  let running: Promise<void> | undefined
  const run = async () => {
    if (!alone) alone = await servesAlone()
    if (!alone) return report({ event: 'roster_variants_flatten_skipped' }, 'warn')
    const { done, failed, error, ...totals } = await flattenAllRosterVariants(repository)
    log({ event: 'roster_variants_flattened', ...totals, done })
    if (failed) report({ event: 'roster_variants_flatten_failed', players: failed, error })
    finished = done
  }
  return () => {
    if (finished) return Promise.resolve()
    running ??= run()
      .catch((error: unknown) => report({ event: 'roster_variants_flatten_failed', error }))
      .finally(() => {
        running = undefined
      })
    return running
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
