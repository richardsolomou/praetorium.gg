import fs from 'node:fs'
import path from 'node:path'
import { parseArgs } from 'node:util'

/**
 * Tells each owner, once, which of their lists hold units that read from the record `scripts/freezeSavedPicks.ts` kept,
 * because the data no longer builds them (`src/server/frozenPickNotices.ts`): one notice an owner, kept in their
 * notifications and pushed through the app's own senders where the environment configures them. It prices each list
 * from a catalogue directory as `scripts/pointsNoticesDryRun.ts` does, so it finds none while the catalogue still builds
 * every kept pick. Without `--send` it only reads, and prints counts. `--limit <n>` sends to at most n owners; the stop
 * file `data-dev/stop-frozen-pick-notices` stops it before the next batch; an owner who already holds the notice is
 * skipped, so a rerun sends nobody a second one. It prints no player's name or list. A list saved before the copy the
 * published translations read is served them first, as its owner is, so it needs those translations from `DATA_DIR` or
 * the private bucket (`R2_*`), and stops where they don't load rather than tell someone of a unit VS Data still builds.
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

// Telemetry reads its project from the environment, so with none it exports nothing; it is cleared before anything that
// reports is imported.
for (const name of ['VITE_POSTHOG_PROJECT_TOKEN', 'VITE_POSTHOG_HOST']) delete process.env[name]
const [
  { connect, databaseUrl },
  { AccountRepository },
  { catalogueEditionLoaders, EVERY_VERSION },
  { frozenPickNotices },
  { ProductOperator },
  { ProductRepository },
  { pushSenderFromEnvironment },
  { pushNotifier, storeThenPush },
  { loadedSavedPicks, savedPicksPin, servedRoster },
  { webPushSenderFromEnvironment },
  { translatesSavedAt },
  { calculateRosterPrice, savedRosterPriceInput },
  { loadSnapshot },
] = await Promise.all([
  import('../src/db/database'),
  import('../src/server/accountRepository'),
  import('../src/server/catalogueEditions'),
  import('../src/server/frozenPickNotices'),
  import('../src/server/productOperator'),
  import('../src/server/productRepository'),
  import('../src/server/push'),
  import('../src/server/pushNotifier'),
  import('../src/server/savedPicks'),
  import('../src/server/webPush'),
  import('../src/core/savedPicks'),
  import('../src/shared/pricing'),
  import('./lib/catalogueSnapshotLoad'),
])

// The loaders alone, not the app, whose start sends reminders and notices from whatever database it is pointed at.
const { catalogue, rules } = loadSnapshot(directory)
const editions = catalogueEditionLoaders(
  directory,
  () => catalogue,
  () => rules,
  null,
  EVERY_VERSION,
)
const database = connect(databaseUrl())
const repository = new ProductRepository(new AccountRepository(database), new ProductOperator(database))
const app = values.send ? pushSenderFromEnvironment((tokens) => repository.deletePushTokens(tokens)) : null
const web = values.send ? webPushSenderFromEnvironment((endpoints) => repository.deleteWebPushSubscriptions(endpoints)) : null

try {
  const counts = await frozenPickNotices(database, {
    serve: async (roster) => {
      if (translatesSavedAt(savedPicksPin.copiedAt, roster.updatedAt)) await loadedSavedPicks()
      return servedRoster(roster)
    },
    price: (roster) => {
      const loaded = editions.catalogueFor(roster.catalogueId)
      return loaded ? calculateRosterPrice(savedRosterPriceInput(roster), loaded, editions.rulesFor(roster.catalogueId)) : null
    },
    send: values.send ? storeThenPush(repository, pushNotifier(repository, { app, web })) : undefined,
    limit,
    stop: () => (fs.existsSync(STOP) ? `stopped by ${STOP}` : undefined),
  })
  console.log(
    `${counts.lists} lists with units to reselect, ${counts.units} units, ${counts.owners} owners, ${counts.alreadyTold} already told, ` +
      `${counts.unpriced} lists not priced, ${counts.due} notices ${values.send ? 'due' : 'it would send'}, ${counts.sent} sent`,
  )
  if (values.send) console.log(`push: ${app ? 'app on' : 'app off'}, ${web ? 'browsers on' : 'browsers off'}`)
  if (counts.stopped) console.log(counts.stopped)
  // A guest seat's or practice opponent's notice is never kept, so `sent` can fall short of `due` on a run that finished.
  process.exitCode = counts.stopped ? 1 : 0
} finally {
  await database.$client.end({ timeout: 5 })
}
