import path from 'node:path'
import { isDeepStrictEqual, parseArgs } from 'node:util'
import {
  ARMY_SUMMARIES_MAX,
  type ArmyListing,
  type ArmySummary,
  type StoredArmySummary,
  summarisedVersions,
  summaryRow,
} from '../src/core/armySummaries'
import { catalogueEditionId } from '../src/core/catalogueEdition'
import { chunks } from '../src/core/collections'
import { connect, databaseUrl } from '../src/db/database'
import { AccountRepository } from '../src/server/accountRepository'
import { catalogueEditionLoaders } from '../src/server/catalogueEditions'
import { ProductOperator } from '../src/server/productOperator'
import { ProductRepository } from '../src/server/productRepository'
import { currentFingerprint, playedFingerprint, priceRevision, pricingFingerprint } from '../src/server/pricingFingerprint'
import { rosterAssessment } from '../src/server/rosterStatus'
import { BattleFeedService } from '../src/server/services/battleFeedService'
import { RosterService } from '../src/server/services/rosterService'
import { StandingsRefresh } from '../src/server/standingsRefresh'
import { pickedArmies, publicRostersOn, type SummarisedArmy } from '../src/server/summarisedArmies'
import { calculateRosterAssessment, savedRosterPriceInput } from '../src/shared/pricing'
import { loadSnapshot } from './lib/catalogueSnapshotLoad'

/**
 * Checks the summaries of every public list on the current rules version or one before it, and of every army a finished
 * public battle fielded on any, which the server stores itself (`src/server/armySummaries.ts`). `--check` prices each list
 * here as the server does, under the fingerprint it is stored under (its pricing input, or a battle's army's log revision
 * and prices), stores nothing, and prints, per rules version, how many stored summaries differ from today's, are missing or
 * were priced from other input, and how many stored rows no list read here owns (extra), exiting non-zero unless the first
 * three are 0, and, with `--all`, extra and lists it could not store (a battle that changed while it was read) too. A list
 * on the current version is stored once Discover next reads it, so one saved or repriced since counts as not stored yet,
 * which fails only `--all`. Both print counts only, never a list, player or ID.
 *
 * `--all` takes every public list whatever its version, and without `--check` stores them, to verify the store and the
 * check on a throwaway copy of production. Never run it against production: it stores previews' lists too, which the
 * server never reads.
 *
 *   DATABASE_URL=… pnpm exec tsx scripts/storeArmySummaries.ts <catalogue directory> --check [--all]
 *   DATABASE_URL=<copy> pnpm exec tsx scripts/storeArmySummaries.ts <catalogue directory> --all
 */
const { values, positionals } = parseArgs({
  options: { check: { type: 'boolean' }, all: { type: 'boolean' } },
  allowPositionals: true,
})
const [given] = positionals
if (!given || positionals.length !== 1 || !(values.check || values.all))
  throw new Error('Usage: DATABASE_URL=… storeArmySummaries.ts <catalogue directory> --check [--all], or --all alone on a copy')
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
const factions = async () => editions.battleFactions()
const summarised = summarisedVersions(editions.factions()?.factions ?? [])
const rosters = new RosterService(repository, Date.now)
const battles = new BattleFeedService(repository, Date.now, new StandingsRefresh(repository, factions))

type Priceable = SummarisedArmy['priceable']

// As `cachedRosterAssessmentsFor` prices a list it holds no price for.
function summaryOf(roster: Priceable): ArmySummary {
  const versionRules = editions.rulesFor(roster.catalogueId)
  const priced = versionRules
    ? calculateRosterAssessment(savedRosterPriceInput(roster), editions.catalogueFor(roster.catalogueId), versionRules)
    : null
  const { points, verdict, fielded } = rosterAssessment(roster, priced)
  return { points, problem: verdict.problem, fielded }
}

const versions = values.all ? (catalogueId: string) => summarised(catalogueId) ?? 'earlier' : summarised
const counts = new Map<string, Record<string, number>>()
const count = (version: string, label: string) => {
  const byLabel = counts.get(version) ?? {}
  byLabel[label] = (byLabel[label] ?? 0) + 1
  counts.set(version, byLabel)
}
const versionOf = (catalogueId: string) => catalogueEditionId(catalogueId) ?? 'base'

const listed: { version: string; row: StoredArmySummary }[] = []
// As `fingerprintOf` in `src/server/armySummaries.ts` keys a list's stored summary.
const fingerprintOf = (listing: ArmyListing, priceable: Priceable) => {
  const every = (catalogueId: string) => priceRevision(editions.pricesRevision(catalogueId), editions.everyPricesRevision())
  if (listing.battleId !== null) return playedFingerprint(listing, every(listing.catalogueId))
  if (versions(priceable.catalogueId) === 'current') return currentFingerprint(priceable, every(priceable.catalogueId))
  return pricingFingerprint(priceable, editions.pricesRevision(priceable.catalogueId))
}
const add = (listing: ArmyListing, priceable: Priceable) => {
  const fingerprint = fingerprintOf(listing, priceable)
  const priced = { catalogueId: priceable.catalogueId, fingerprint: fingerprint ?? '' }
  const row = fingerprint ? summaryRow(listing, priced, summaryOf(priceable), versions) : null
  if (row) listed.push({ version: versionOf(row.catalogueId), row })
  // A list folded onto a version whose summaries are not stored, or one its version could not price.
  else count(versionOf(priced.catalogueId), 'not storable')
}

for await (const page of publicRostersOn(rosters, (catalogueId) => versions(catalogueId) !== null))
  for (const { listing, priceable } of page) add(listing, priceable)
for await (const { armies: page } of battles.playedArmyPages(await factions())) {
  const { armies, changed } = await pickedArmies(
    battles,
    page.map(({ army }) => army),
  )
  for (const { listing, priceable } of armies) add(listing, priceable)
  for (const catalogueId of changed) count(versionOf(catalogueId), 'not storable')
}

let matched = 0
for (const batch of chunks(listed, ARMY_SUMMARIES_MAX)) {
  if (!values.check) {
    await repository.storeArmySummaries(batch.map(({ row }) => row))
    for (const { version } of batch) count(version, 'sent')
    continue
  }
  const stored = new Map(
    (await repository.armySummaries(batch.map(({ row }) => ({ key: row.key, userId: row.userId })))).map((row) => [row.key, row]),
  )
  matched += stored.size
  for (const { version, row } of batch) {
    const kept = stored.get(row.key)
    count(version, 'checked')
    const current = row.battleId === null && versions(row.catalogueId) === 'current'
    if (current && kept?.fingerprint !== row.fingerprint) count(version, 'not stored yet')
    else if (!kept) count(version, 'missing')
    else if (kept.fingerprint !== row.fingerprint) count(version, 'other input')
    else if (!isDeepStrictEqual({ ...kept }, { ...row })) count(version, 'differs')
  }
}
if (!listed.length) console.log(values.all ? 'No public lists' : 'No public lists on a released rules version or battles')
for (const [version, byLabel] of [...counts].sort(([left], [right]) => left.localeCompare(right)))
  console.log(
    `${version}: ${Object.entries(byLabel)
      .map(([label, value]) => `${value} ${label}`)
      .join(', ')}`,
  )
// Rows for no list read here: lists made private or edited since, or, after `--all` on a copy, anything the copy's server wrote.
const extra = values.check ? (await repository.armySummaryCount()) - matched : 0
if (values.check) console.log(`${extra} extra`)
const failed = (byLabel: Record<string, number>) =>
  byLabel.missing || byLabel['other input'] || byLabel.differs || (values.all && (byLabel['not storable'] || byLabel['not stored yet']))
if (values.check && ((values.all && extra > 0) || [...counts.values()].some(failed))) process.exitCode = 1
await database.$client.end({ timeout: 5 })
