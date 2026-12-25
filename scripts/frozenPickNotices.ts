import path from 'node:path'
import { parseArgs } from 'node:util'
import { listNoticeRun } from './lib/listNoticeRun'
import { noticeSend } from './lib/noticeSend'

/**
 * Tells each owner, once, which of their lists hold units the data no longer builds (`FrozenPick`). Without `--send` it only
 * prints counts; `data-dev/stop-frozen-pick-notices` stops it before the next batch, and a rerun skips owners already told.
 *
 *   DATABASE_URL=… pnpm exec tsx scripts/frozenPickNotices.ts [catalogue directory] [--send [--limit <n>]]
 */
const { values, positionals } = parseArgs({ options: { send: { type: 'boolean' }, limit: { type: 'string' } }, allowPositionals: true })
if (positionals.length > 1) throw new Error('Usage: DATABASE_URL=… frozenPickNotices.ts [catalogue directory] [--send [--limit <n>]]')
const directory = path.resolve(positionals[0] ?? 'catalogue-data')
const sending = noticeSend(values, 'data-dev/stop-frozen-pick-notices')

// Loaded after the run, which clears telemetry's environment first.
const run = await listNoticeRun(directory, { send: Boolean(values.send) })
const { frozenPickNotices } = await import('../src/server/frozenPickNotices')

try {
  const counts = await frozenPickNotices(run.database, {
    ...run,
    limit: sending.limit,
    stop: sending.stop,
  })
  console.log(
    `${counts.lists} lists with units to reselect, ${counts.units} units, ${counts.owners} owners, ${counts.alreadyTold} already told, ` +
      `${counts.unpriced} lists not priced, ${sending.due(counts)}`,
  )
  sending.finish(counts, run.pushes)
} finally {
  await run.close()
}
