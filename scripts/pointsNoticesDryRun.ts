import path from 'node:path'
import { parseArgs } from 'node:util'
import { pricingCatalogueId } from '../src/core/armySummaries'
import { catalogueEditionId } from '../src/core/catalogueEdition'
import type { RosterPointsMark } from '../src/core/rosterPointsMarks'
import { connect, databaseUrl } from '../src/db/database'
import { AccountRepository } from '../src/server/accountRepository'
import { catalogueEditionLoaders } from '../src/server/catalogueEditions'
import { ProductOperator } from '../src/server/productOperator'
import { ProductRepository } from '../src/server/productRepository'
import { noticeRosterPointsChanges } from '../src/server/rosterPointsNotices'
import { rosterAssessment } from '../src/server/rosterStatus'
import { calculateRosterAssessment, savedRosterPriceInput } from '../src/shared/pricing'
import { loadSnapshot } from './lib/catalogueSnapshotLoad'

/**
 * Runs the points-notice job (`src/server/rosterPointsNotices.ts`) once against a database and catalogue directory without
 * sending a notice or writing a mark: each page's marks stand in for the ones storing would replace, so it counts what a
 * run would send. It skips the store's rollback guard, so it can only count more notices than a run would send.
 *
 * Prints counts only: lists checked, lists repriced, notices it would send, and rules versions that are not the default
 * it loaded to price them (a server reads its faction list from the compiled runtime, so the faction list this script
 * builds from every version is left out). Exits non-zero when it would send a notice or loaded such a version.
 *
 *   DATABASE_URL=… pnpm exec tsx scripts/pointsNoticesDryRun.ts <catalogue directory>
 */
const { positionals } = parseArgs({ allowPositionals: true })
const [given] = positionals
if (!given || positionals.length !== 1) throw new Error('Usage: DATABASE_URL=… pointsNoticesDryRun.ts <catalogue directory>')
const directory = path.resolve(given)

// The loaders alone, not the app, whose start sends reminders and notices from whatever database it is pointed at.
const { catalogue, rules } = loadSnapshot(directory)
const editions = catalogueEditionLoaders(
  directory,
  () => catalogue,
  () => rules,
)
const database = connect(databaseUrl())
const repository = new ProductRepository(new AccountRepository(database), new ProductOperator(database))

const marks = new Map<string, RosterPointsMark>()
const loaded = new Set<string>()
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
        if (editions.loadsOnDemand(roster.catalogueId)) loaded.add(catalogueEditionId(pricingCatalogueId(roster.catalogueId)) ?? '')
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
