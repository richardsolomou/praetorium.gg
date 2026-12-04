import path from 'node:path'
import { isDeepStrictEqual, parseArgs } from 'node:util'
import { ARMY_SUMMARIES_MAX, type ArmySummary, onEarlierRulesVersion, type StoredArmySummary } from '../src/core/armySummaries'
import { catalogueEditionId } from '../src/core/catalogueEdition'
import { chunks } from '../src/core/collections'
import { playedPriceable } from '../src/core/playedArmies'
import { ROSTER_DISCOVERY_MAX_PAGE_SIZE, type RosterDiscoveryCursor } from '../src/core/rosterDiscovery'
import { connect, databaseUrl } from '../src/db/database'
import { AccountRepository } from '../src/server/accountRepository'
import { catalogueEditionLoaders } from '../src/server/catalogueEditions'
import { ProductOperator } from '../src/server/productOperator'
import { ProductRepository } from '../src/server/productRepository'
import type { cachedRosterAssessmentsFor } from '../src/server/rosterPrices'
import { rosterAssessment } from '../src/server/rosterStatus'
import { BattleFeedService } from '../src/server/services/battleFeedService'
import { RosterService } from '../src/server/services/rosterService'
import { StandingsRefresh } from '../src/server/standingsRefresh'
import { calculateRosterAssessment, savedRosterPriceInput } from '../src/shared/pricing'
import { loadSnapshot } from './lib/catalogueSnapshotLoad'

/**
 * Stores what Discover and the Played tab show of every public list and every army a finished public battle fielded on
 * a rules version before the current one, priced as the server prices it (`src/server/armySummaries.ts`), so those
 * lists read without loading their version. Lists on the current version are left out, as the server leaves them, since
 * a points update reprices them in place. Run it once a deploy makes a new rules version the default.
 *
 * `--check` stores nothing and prints, per rules version, how many stored summaries differ from today's, are missing or
 * were priced for an older save, exiting non-zero unless all are 0. Both print counts only, never a list, player or ID.
 *
 * `--all` takes every list whatever its version, to verify the backfill and check on a throwaway copy of production
 * while every list is on the current version. Never run it against production: the current version's rows would go
 * stale at its next points update and still be served once it stops being current.
 *
 *   DATABASE_URL=… pnpm exec tsx scripts/storeArmySummaries.ts <catalogue directory> [--all] [--check]
 */
const { values, positionals } = parseArgs({
  options: { check: { type: 'boolean' }, all: { type: 'boolean' } },
  allowPositionals: true,
})
const [given] = positionals
if (!given || positionals.length !== 1)
  throw new Error('Usage: DATABASE_URL=… storeArmySummaries.ts <catalogue directory> [--all] [--check]')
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
const onEarlier = onEarlierRulesVersion(editions.factions()?.factions ?? [])
const rosters = new RosterService(repository, Date.now)
const battles = new BattleFeedService(repository, Date.now, new StandingsRefresh(repository, factions))

type Priceable = Parameters<typeof cachedRosterAssessmentsFor>[0][number]

// As `cachedRosterAssessmentsFor` prices a list it holds no price for.
function summaryOf(roster: Priceable): ArmySummary {
  const versionRules = editions.rulesFor(roster.catalogueId)
  const priced = versionRules
    ? calculateRosterAssessment(savedRosterPriceInput(roster), editions.catalogueFor(roster.catalogueId), versionRules)
    : null
  const { points, verdict, fielded } = rosterAssessment(roster, priced)
  return { points, problem: verdict.problem, fielded }
}

const listed: { version: string; row: StoredArmySummary }[] = []
// `catalogueId` is the one the server decides by: a played army's as fielded, before its copy's IDs are read as current.
const taken = (catalogueId: string) => values.all || onEarlier(catalogueId)
const add = (catalogueId: string, priceable: Priceable, userId: string) => {
  if (!taken(catalogueId)) return
  listed.push({
    version: catalogueEditionId(catalogueId) ?? 'base',
    row: { key: priceable.id, userId, updatedAt: Number(priceable.updatedAt), ...summaryOf(priceable) },
  })
}

let before: RosterDiscoveryCursor | null = null
do {
  const page = await rosters.discoverRosters({
    audience: 'public',
    viewerId: null,
    sort: 'updated-desc',
    catalogueIds: null,
    detachmentIds: null,
    before,
    limit: ROSTER_DISCOVERY_MAX_PAGE_SIZE,
  })
  for (const { priceable, owner } of page.rosters) add(priceable.catalogueId, priceable, owner.id)
  before = page.nextCursor
} while (before)

const armies = await battles.everyPlayedArmy(null, await factions())
if (!armies) throw new Error('There are more public battles than the Played counts read')
for (const batch of chunks(
  armies.filter((army) => taken(army.catalogueId)),
  100,
)) {
  const picked = await battles.playedArmyPicks(batch)
  for (const [index, army] of batch.entries()) add(army.catalogueId, playedPriceable(army, picked[index]!), army.player.id)
}

const counts = new Map<string, Record<string, number>>()
const count = (version: string, label: string) => {
  const byLabel = counts.get(version) ?? {}
  byLabel[label] = (byLabel[label] ?? 0) + 1
  counts.set(version, byLabel)
}
for (const batch of chunks(listed, ARMY_SUMMARIES_MAX)) {
  if (!values.check) {
    await repository.storeArmySummaries(batch.map(({ row }) => row))
    for (const { version } of batch) count(version, 'stored')
    continue
  }
  const stored = new Map((await repository.armySummaries(batch.map(({ row }) => row.key))).map((row) => [row.key, row]))
  for (const { version, row } of batch) {
    const kept = stored.get(row.key)
    count(version, 'checked')
    if (!kept) count(version, 'missing')
    else if (kept.updatedAt !== row.updatedAt) count(version, 'older save')
    else if (!isDeepStrictEqual({ ...kept }, { ...row })) count(version, 'differs')
  }
}
if (!listed.length) console.log(values.all ? 'No public lists' : 'No public lists on an earlier rules version')
for (const [version, byLabel] of [...counts].sort(([left], [right]) => left.localeCompare(right)))
  console.log(
    `${version}: ${Object.entries(byLabel)
      .map(([label, value]) => `${value} ${label}`)
      .join(', ')}`,
  )
if (values.check && [...counts.values()].some((byLabel) => byLabel.missing || byLabel['older save'] || byLabel.differs))
  process.exitCode = 1
await database.$client.end({ timeout: 5 })
