import fs from 'node:fs'
import path from 'node:path'
import { parseArgs } from 'node:util'
import { listNoticeRun } from './lib/listNoticeRun'

/**
 * Tells each owner, once, which of their lists hold units that read from the record `scripts/freezeSavedPicks.ts` kept,
 * because the data no longer builds them (`src/server/frozenPickNotices.ts`): one notice an owner, kept in their
 * notifications and pushed through the app's own senders where the environment configures them. It prices each list
 * from a catalogue directory as `scripts/pointsNoticesDryRun.ts` does, so it finds none while the catalogue still builds
 * every kept pick. Without `--send` it only reads, and prints counts. `--limit <n>` sends to at most n owners; the stop
 * file `data-dev/stop-frozen-pick-notices` stops it before the next batch; an owner who already holds the notice is
 * skipped, so a rerun sends nobody a second one. It prints no player's name or list. It serves each list as
 * `scripts/lib/listNoticeRun.ts` says, and stops where the published translations don't load rather than tell someone
 * of a unit VS Data still builds.
 *
 *   DATABASE_URL=… pnpm exec tsx scripts/frozenPickNotices.ts [catalogue directory] [--send [--limit <n>]]
 */
const { values, positionals } = parseArgs({ options: { send: { type: 'boolean' }, limit: { type: 'string' } }, allowPositionals: true })
if (positionals.length > 1) throw new Error('Usage: DATABASE_URL=… frozenPickNotices.ts [catalogue directory] [--send [--limit <n>]]')
const directory = path.resolve(positionals[0] ?? 'catalogue-data')
const limit = values.limit === undefined ? undefined : Number(values.limit)
if (limit !== undefined && !(Number.isInteger(limit) && limit > 0)) throw new Error('--limit takes a positive whole number')
if (limit !== undefined && !values.send) throw new Error('--limit only applies to --send')
const STOP = 'data-dev/stop-frozen-pick-notices'

// Loaded after the run, which clears telemetry's environment first.
const run = await listNoticeRun(directory, { send: Boolean(values.send) })
const { frozenPickNotices } = await import('../src/server/frozenPickNotices')

try {
  const counts = await frozenPickNotices(run.database, {
    ...run,
    limit,
    stop: () => (fs.existsSync(STOP) ? `stopped by ${STOP}` : undefined),
  })
  console.log(
    `${counts.lists} lists with units to reselect, ${counts.units} units, ${counts.owners} owners, ${counts.alreadyTold} already told, ` +
      `${counts.unpriced} lists not priced, ${counts.due} notices ${values.send ? 'due' : 'it would send'}, ${counts.sent} sent`,
  )
  if (values.send) console.log(run.pushes)
  if (counts.stopped) console.log(counts.stopped)
  // A guest seat's or practice opponent's notice is never kept, so `sent` can fall short of `due` on a run that finished.
  process.exitCode = counts.stopped ? 1 : 0
} finally {
  await run.close()
}
