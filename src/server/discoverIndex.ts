import { byId, chunks, remember } from '../core/collections'
import { discoverCounts, type DiscoverCountsFilter, type DiscoverRow } from '../core/discoverCounts'
import { readLoadout } from '../core/fieldedUnits'
import { matchesPlayedArmy } from '../core/playedArmies'
import type { RosterPick } from '../core/roster'
import { ROSTER_DISCOVERY_MAX_PAGE_SIZE, type RosterDiscoveryCursor, rosterVersionKey, spendsItsPoints } from '../core/rosterDiscovery'
import { againstFamilies } from '../core/rosterDiscoveryScope'
import { matchesSearch } from '../core/text'
import { tournamentEventSize } from '../core/tournamentDiscovery'
import { app } from './app'
import { playedPriceable } from './playedArmiesPage'
import { cachedRosterAssessmentsFor } from './rosterPrices'
import { matchesTournamentSearch } from './tournamentDiscoveryPage'
import { reportServerFailure } from './serverTelemetry'

/** How long one read of every public roster serves every reader's counts; a roster saved meanwhile counts after it. */
const COMMUNITY_HOLD_MS = 60_000
/** The most public rosters counted, in the largest pages; past it the counts are left out rather than undercounted. */
const COMMUNITY_PAGES = 400

/** Armies whose battle logs one read fetches, well under the product database's cap on battles per read. */
const PICKS_BATCH = 100

type Faction = NonNullable<Awaited<ReturnType<ReturnType<typeof app>['factionIndexFor']>>>['factions'][number]
type CommunityRow = DiscoverRow & { version: string; ownerId: string; inRange: boolean }

let communityHeld: { until: number; rows: Promise<CommunityRow[] | null> } | null = null
let communityRead: CommunityRow[] | null = null
/** What each finished battle fielded, which never changes, by `battle:player`. */
const fielded = new Map<string, { picks: readonly RosterPick[]; fieldedAt?: number }>()
/** Each tournament list's units as the loadout filters read them, kept while the import that read it is served. */
const tournamentLoadouts = new WeakMap<object, ReturnType<typeof readLoadout>>()

const named = (faction: Faction | undefined, detachmentIds: readonly string[]) => [
  faction?.displayName,
  ...(faction?.detachments.filter(({ id }) => detachmentIds.includes(id)).map(({ name }) => name) ?? []),
]

async function readCommunity(indexed: ReadonlyMap<string, Faction>): Promise<CommunityRow[] | null> {
  const rows: CommunityRow[] = []
  let before: RosterDiscoveryCursor | null = null
  for (let page = 0; page < COMMUNITY_PAGES; page++) {
    const { rosters, nextCursor } = await app().service.rosterService.discoverRosters({
      audience: 'public',
      viewerId: null,
      sort: 'updated-desc',
      catalogueIds: null,
      detachmentIds: null,
      before,
      limit: ROSTER_DISCOVERY_MAX_PAGE_SIZE,
    })
    const assessments = await cachedRosterAssessmentsFor(rosters.map(({ priceable }) => priceable))
    for (const [index, { summary, owner }] of rosters.entries()) {
      const { points, verdict, fielded: built } = assessments[index]!
      const words = [summary.name, owner.name, ...named(indexed.get(summary.catalogueId), summary.detachmentIds)]
      rows.push({
        source: 'community',
        version: rosterVersionKey(summary.id, summary.updatedAt),
        ownerId: owner.id,
        inRange: spendsItsPoints(points, summary),
        catalogueId: summary.catalogueId,
        detachmentIds: summary.detachmentIds,
        units: readLoadout(built, summary.catalogueId),
        limit: summary.limit,
        disposition: summary.disposition ?? null,
        points,
        problem: verdict.problem,
        matches: (q) => words.some((word) => word !== undefined && matchesSearch(word, q)),
      })
    }
    if (!nextCursor) return rows
    before = nextCursor
  }
  return null
}

function communityRows(indexed: ReadonlyMap<string, Faction>) {
  const now = Date.now()
  if (!communityHeld || communityHeld.until <= now) {
    const rows = readCommunity(indexed)
    communityHeld = { until: now + COMMUNITY_HOLD_MS, rows }
    rows.then(
      (read) => {
        communityRead = read
      },
      (error: unknown) => {
        if (communityHeld?.rows === rows) communityHeld = null
        // Readers go on with the last finished read meanwhile, so a failed one must still reach error tracking.
        reportServerFailure({ event: 'discover_index_failed', error })
      },
    )
  }
  // Only the first read keeps a reader waiting; after it, the last finished read answers while the next is made.
  return communityRead ?? communityHeld.rows
}

async function playedRows(viewerId: string | null, indexed: ReadonlyMap<string, Faction>, now: number) {
  const instance = app()
  const armies = await instance.service.battleFeedService.everyPlayedArmy(viewerId, await instance.battleFactionsFor())
  if (!armies) return null
  const keyOf = (army: (typeof armies)[number]) => `${army.battle}:${army.player.id}`
  const unread = armies.filter((army) => !fielded.has(keyOf(army)))
  for (const batch of chunks(unread, PICKS_BATCH)) {
    const read = await instance.service.battleFeedService.playedArmyPicks(batch)
    for (const [index, army] of batch.entries()) fielded.set(keyOf(army), read[index]!)
  }
  const picked = armies.map((army) => fielded.get(keyOf(army))!)
  const assessments = await cachedRosterAssessmentsFor(armies.map((army, index) => playedPriceable(army, picked[index]!)))
  return armies.map((army, index): DiscoverRow => {
    const { points, verdict, fielded: built } = assessments[index]!
    const faction = indexed.get(army.catalogueId) ?? indexed.get(army.copied.catalogueId)
    return {
      source: 'played',
      catalogueId: army.copied.catalogueId,
      detachmentIds: army.copied.detachmentIds,
      units: readLoadout(built, army.copied.catalogueId),
      limit: army.limit,
      disposition: army.disposition,
      points,
      problem: verdict.problem,
      result: army.outcome.result,
      against: army.against,
      playedAt: army.playedAt,
      matches: (q) => matchesPlayedArmy(army, { q }, now, faction?.displayName),
    }
  })
}

function tournamentRows(indexed: ReadonlyMap<string, Faction>) {
  return (app().winningLists.lists().lists ?? []).map((list): DiscoverRow => ({
    source: 'tournament',
    catalogueId: list.catalogueId,
    detachmentIds: list.detachmentIds,
    units: remember(tournamentLoadouts, list, () => readLoadout(list.fielded, list.catalogueId)),
    limit: list.limit,
    disposition: list.disposition,
    points: list.points,
    problem: list.problem,
    placing: list.placing,
    players: tournamentEventSize(list.event.players),
    matches: (q) => matchesTournamentSearch(list, indexed.get(list.catalogueId), q),
  }))
}

/**
 * How many lists Discover holds under each value of each filter beside the others in use, over every list it could show
 * this reader: other players' public rosters, battles they did not sit in, and tournament lists. Null while a feed is too
 * large to count whole.
 */
export async function discoverCountsFor(filter: DiscoverCountsFilter, viewerId: string | null) {
  const factions = (await app().factionIndexFor())?.factions ?? []
  const indexed = byId(factions)
  const now = Date.now()
  const [community, played] = await Promise.all([communityRows(indexed), playedRows(viewerId, indexed, now)])
  if (!community || !played) return null
  // Counted as Discover shows them: only community lists that spend their points.
  const rows = [...community.filter((row) => row.inRange && row.ownerId !== viewerId), ...played, ...tournamentRows(indexed)]
  const read = filter.against ? { ...filter, against: againstFamilies(filter.against, factions) } : filter
  return discoverCounts(rows, read, indexed, now)
}

/**
 * The saved roster versions the last finished read of every public roster found outside their points range, which Discover
 * leaves out so a page fills from one read and agrees with its counts. It never waits: it starts the next read when the last
 * has expired and answers null until one has finished, or while there are too many public rosters to read whole. A version
 * saved since that read is not here, so a page still checks each of its own rows.
 */
export function heldVersionsOutsidePointsRange(): ReadonlySet<string> | null {
  void app()
    .factionIndexFor()
    .then((index) => communityRows(byId(index?.factions ?? [])))
    // `communityRows` reports a failed read itself.
    .catch(() => undefined)
  return communityRead && new Set(communityRead.flatMap((row) => (row.inRange ? [] : [row.version])))
}
