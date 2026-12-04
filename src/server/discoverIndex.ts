import { byId, remember } from '../core/collections'
import { discoverCounts, type DiscoverCountsFilter, type DiscoverRow } from '../core/discoverCounts'
import { readLoadout } from '../core/fieldedUnits'
import { matchesPlayedArmy } from '../core/playedArmies'
import { ROSTER_DISCOVERY_MAX_PAGE_SIZE, type RosterDiscoveryCursor, rosterVersionKey, spendsItsPoints } from '../core/rosterDiscovery'
import { againstFamilies } from '../core/rosterDiscoveryScope'
import { matchesSearch } from '../core/text'
import { tournamentEventSize } from '../core/tournamentDiscovery'
import { app } from './app'
import { armySummariesFor, playedSummariesFor } from './armySummaries'
import { matchesTournamentSearch } from './tournamentDiscoveryPage'
import { reportServerFailure } from './serverTelemetry'

/** How long one read of every public roster serves every reader's counts; a roster saved meanwhile counts after it. */
const COMMUNITY_HOLD_MS = 60_000
/** The most public rosters counted, in the largest pages; past it the counts are left out rather than undercounted. */
const COMMUNITY_PAGES = 400

type Faction = NonNullable<Awaited<ReturnType<ReturnType<typeof app>['factionIndexFor']>>>['factions'][number]
type CommunityRow = DiscoverRow & { version: string; ownerId: string; inRange: boolean }

let communityHeld: { until: number; rows: Promise<CommunityRow[] | null> } | null = null
let communityRead: CommunityRow[] | null = null
/** When `communityRead` finished, so a read its refreshes failed to replace stops answering. */
let communityReadAt = 0
/** When `communityRead` started, so a slow read never replaces one that started after it. */
let communityReadStarted = 0

/**
 * The last finished read while it is under two holds old. A points update can move a list across its range at the same
 * version, so the counts and the exclusions stop trusting a read whose refreshes keep failing.
 */
const freshCommunityRead = () => (communityRead && Date.now() - communityReadAt <= 2 * COMMUNITY_HOLD_MS ? communityRead : null)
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
    const summaries = await armySummariesFor(
      rosters.map(({ priceable, owner }) => ({
        listing: { id: priceable.id, userId: owner.id, battleId: null, catalogueId: priceable.catalogueId },
        priceable,
        whole: true,
      })),
    )
    for (const [index, { summary, owner }] of rosters.entries()) {
      const { points, problem, fielded: built } = summaries[index]!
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
        problem,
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
        if (now < communityReadStarted) return
        communityRead = read
        communityReadAt = Date.now()
        communityReadStarted = now
      },
      (error: unknown) => {
        // The next read waits a hold from the failure, so readers paging on through an outage do not restart the scan each time.
        if (communityHeld?.rows === rows) communityHeld = { until: Date.now() + COMMUNITY_HOLD_MS, rows }
        // Readers go on with the last finished read meanwhile, so a failed one must still reach error tracking.
        reportServerFailure({ event: 'discover_index_failed', error })
      },
    )
  }
  // Only the first read keeps a reader waiting; after it, the last fresh read answers while the next is made.
  return freshCommunityRead() ?? communityHeld.rows
}

async function playedRows(viewerId: string | null, indexed: ReadonlyMap<string, Faction>, now: number) {
  const instance = app()
  const armies = await instance.service.battleFeedService.everyPlayedArmy(viewerId, await instance.battleFactionsFor())
  if (!armies) return null
  const summaries = await playedSummariesFor(armies, viewerId)
  return armies.flatMap((army, index): DiscoverRow[] => {
    const summary = summaries[index]
    if (!summary) return []
    const { points, problem, fielded: built } = summary
    const faction = indexed.get(army.catalogueId) ?? indexed.get(army.copied.catalogueId)
    return [
      {
        source: 'played',
        catalogueId: army.copied.catalogueId,
        detachmentIds: army.copied.detachmentIds,
        units: readLoadout(built, army.copied.catalogueId),
        limit: army.limit,
        disposition: army.disposition,
        points,
        problem,
        result: army.outcome.result,
        against: army.against,
        playedAt: army.playedAt,
        matches: (q) => matchesPlayedArmy(army, { q }, now, faction?.displayName),
      },
    ]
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
 * has expired and answers null until one has finished, once the last is two holds old, or while there are too many
 * public rosters to read whole. A version
 * saved since that read is not here, so a page still checks each of its own rows.
 */
export function heldVersionsOutsidePointsRange(): ReadonlySet<string> | null {
  void app()
    .factionIndexFor()
    .then((index) => communityRows(byId(index?.factions ?? [])))
    // `communityRows` reports a failed read itself.
    .catch(() => undefined)
  const read = freshCommunityRead()
  return read && new Set(read.flatMap((row) => (row.inRange ? [] : [row.version])))
}
