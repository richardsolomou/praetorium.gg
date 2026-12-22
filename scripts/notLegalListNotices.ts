import fs from 'node:fs'
import path from 'node:path'
import { parseArgs } from 'node:util'
import { z } from 'zod'
import { listNoticeRun } from './lib/listNoticeRun'

/**
 * Tells each owner, once, which of their lists that were legal are not legal now, at the same points and with nothing to
 * reselect: the lists no other notice speaks for, since the points notice reaches only app players and gives no reason
 * (`src/server/notLegalListNotices.ts`). It runs twice around the change, each time on the code and catalogue directory of
 * its side, and stores no verdict in the database:
 *
 * - `--record`, before the change, writes each active list that is legal to `data-dev/legal-lists-<time>.ndjson`, its ID,
 *   save time and points. The file names players' lists, so it stays in `data-dev`. A list saved between the record and
 *   the change is never told of, so record as close to the deploy as you can.
 * - `--since <that file>`, after it, compares each of those lists not saved since with the list now, and tells its owner
 *   of each one not legal now. Without `--send` it only reads, and prints counts. `--limit <n>` sends to at most n owners; the
 *   stop file `data-dev/stop-not-legal-list-notices` stops it before the next batch; an owner who already holds the notice
 *   is skipped, so a rerun sends nobody a second one.
 *
 * Both serve and price each list as `scripts/lib/listNoticeRun.ts` says, and print no player's name or list.
 *
 *   DATABASE_URL=… pnpm exec tsx scripts/notLegalListNotices.ts [catalogue directory] --record
 *   DATABASE_URL=… pnpm exec tsx scripts/notLegalListNotices.ts [catalogue directory] --since <file> [--send [--limit <n>]]
 */
const USAGE = 'Usage: DATABASE_URL=… notLegalListNotices.ts [catalogue directory] (--record | --since <file> [--send [--limit <n>]])'
const { values, positionals } = parseArgs({
  options: { record: { type: 'boolean' }, since: { type: 'string' }, send: { type: 'boolean' }, limit: { type: 'string' } },
  allowPositionals: true,
})
if (positionals.length > 1 || Boolean(values.record) === (values.since !== undefined)) throw new Error(USAGE)
if (values.record && values.send) throw new Error('--record only reads; --send applies to --since')
const directory = path.resolve(positionals[0] ?? 'catalogue-data')
const limit = values.limit === undefined ? undefined : Number(values.limit)
if (limit !== undefined && !(Number.isInteger(limit) && limit > 0)) throw new Error('--limit takes a positive whole number')
if (limit !== undefined && !values.send) throw new Error('--limit only applies to --send')
const STOP = 'data-dev/stop-not-legal-list-notices'
const RECORD = `data-dev/legal-lists-${new Date().toISOString().replaceAll(':', '-')}.ndjson`

const markSchema = z.object({ id: z.string().min(1), updatedAt: z.number().int().nonnegative(), points: z.number().int().nonnegative() })
// Read before connecting, so a wrong path fails before anything else.
const legalBefore = values.since
  ? new Map(
      fs
        .readFileSync(values.since, 'utf8')
        .split('\n')
        .filter(Boolean)
        .map((line) => markSchema.parse(JSON.parse(line)))
        .map((mark) => [mark.id, mark] as const),
    )
  : null

// Loaded after the run, which clears telemetry's environment first.
const run = await listNoticeRun(directory, { send: Boolean(values.send) })
const { legalLists, notLegalListNotices } = await import('../src/server/notLegalListNotices')

try {
  if (!legalBefore) {
    const { legal, counts } = await legalLists(run.database, run)
    fs.mkdirSync('data-dev', { recursive: true })
    fs.writeFileSync(RECORD, legal.map((mark) => `${JSON.stringify(mark)}\n`).join(''), { mode: 0o600, flag: 'wx' })
    console.log(`${legal.length} legal lists recorded, ${counts.notLegal} not legal, ${counts.unpriced} not priced`)
    console.log(`record: ${RECORD}`)
  } else {
    const counts = await notLegalListNotices(run.database, {
      ...run,
      legalBefore,
      limit,
      stop: () => (fs.existsSync(STOP) ? `stopped by ${STOP}` : undefined),
    })
    console.log(
      `${legalBefore.size} lists recorded legal, ${counts.compared} still active, ${counts.savedSince} saved since, ` +
        `${counts.unpriced} not priced, ${counts.stillLegal} still legal, ${counts.toReselect} with units to reselect, ` +
        `${counts.repriced} repriced, ${counts.lists} not legal to tell of, ${counts.owners} owners, ${counts.alreadyTold} already told, ` +
        `${counts.due} notices ${values.send ? 'due' : 'it would send'}, ${counts.sent} sent`,
    )
    if (values.send) console.log(run.pushes)
    if (counts.stopped) console.log(counts.stopped)
    // A guest seat's or practice opponent's notice is never kept, so `sent` can fall short of `due` on a run that finished.
    process.exitCode = counts.stopped ? 1 : 0
  }
} finally {
  await run.close()
}
