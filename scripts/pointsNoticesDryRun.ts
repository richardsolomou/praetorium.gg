import path from 'node:path'
import { parseArgs } from 'node:util'
import type { RosterPointsMark } from '../src/core/rosterPointsMarks'

/**
 * Runs the points-notice job (`src/server/rosterPointsNotices.ts`) once against a database and catalogue directory without
 * sending a notice or writing a mark: each page's marks stand in for the ones storing would replace, so it counts what a
 * run would send. It skips the store's rollback guard, so it can only count more notices than a run would send.
 *
 * Prints counts only: lists checked, lists repriced, notices it would send, and rules versions that are not the default
 * pricing loaded (a server reads its faction list from the compiled runtime, so the faction list this script builds from
 * every version is left out). Exits non-zero when it would send a notice or loaded such a version.
 *
 *   DATABASE_URL=… pnpm exec tsx scripts/pointsNoticesDryRun.ts <catalogue directory>
 */
const { positionals } = parseArgs({ allowPositionals: true })
const [given] = positionals
if (!given || positionals.length !== 1) throw new Error('Usage: DATABASE_URL=… pointsNoticesDryRun.ts <catalogue directory>')
const directory = path.resolve(given)

// Telemetry reads its project from the environment, so with none it exports nothing; it is cleared before anything that
// reports is imported.
for (const name of ['VITE_POSTHOG_PROJECT_TOKEN', 'VITE_POSTHOG_HOST']) delete process.env[name]
const [
  { connect, databaseUrl },
  { AccountRepository },
  { catalogueEditionLoaders, EVERY_VERSION },
  { ProductOperator },
  { ProductRepository },
  { noticeRosterPointsChanges },
  { rosterAssessment },
  { calculateRosterAssessment, savedRosterPriceInput },
  { loadSnapshot },
] = await Promise.all([
  import('../src/db/database'),
  import('../src/server/accountRepository'),
  import('../src/server/catalogueEditions'),
  import('../src/server/productOperator'),
  import('../src/server/productRepository'),
  import('../src/server/rosterPointsNotices'),
  import('../src/server/rosterStatus'),
  import('../src/shared/pricing'),
  import('./lib/catalogueSnapshotLoad'),
])

const loaded = new Set<string>()
// The loaders alone, not the app, whose start sends reminders and notices from whatever database it is pointed at.
const { catalogue, rules } = loadSnapshot(directory)
const editions = catalogueEditionLoaders(
  directory,
  () => catalogue,
  () => rules,
  null,
  { ...EVERY_VERSION, loaded: (editionId) => loaded.add(editionId) },
)
const database = connect(databaseUrl())
const repository = new ProductRepository(new AccountRepository(database), new ProductOperator(database))

const marks = new Map<string, RosterPointsMark>()
let checked = 0
let repriced = 0
let notices = 0
await noticeRosterPointsChanges(
  {
    pushRosters: async (after, limit) => {
      const page = await repository.pushRosters(after, limit)
      for (const mark of page.marks) marks.set(mark.rosterId, mark)
      checked += page.rosters.length
      return page
    },
    replaceRosterPointsMarks: async (_revision, priced) => priced.flatMap((mark) => marks.get(mark.rosterId) ?? []),
  },
  { notify: (sent) => (notices += sent.length) },
  {
    factionIndex: async () => editions.factions(),
    pricesRevision: (catalogueId) => editions.pricesRevision(catalogueId),
    assess: async (rosters) => {
      repriced += rosters.length
      return rosters.map((roster) => {
        const versionRules = editions.rulesFor(roster.catalogueId)
        const priced = versionRules
          ? calculateRosterAssessment(savedRosterPriceInput(roster), editions.catalogueFor(roster.catalogueId), versionRules)
          : null
        return rosterAssessment(roster, priced)
      })
    },
  },
)
console.log(
  `${checked} lists checked, ${repriced} repriced, ${notices} notices it would send, ${loaded.size} rules versions that are not the default loaded`,
)
if (notices > 0 || loaded.size > 0) process.exitCode = 1
await database.$client.end({ timeout: 5 })
