import { byId, remember } from '../core/collections'
import { discoverCounts, type DiscoverCountsFilter, type DiscoverRow } from '../core/discoverCounts'
import { readLoadout } from '../core/fieldedUnits'
import { matchesPlayedArmy } from '../core/playedArmies'
import { ROSTER_DISCOVERY_MAX_PAGE_SIZE, type RosterDiscoveryCursor } from '../core/rosterDiscovery'
import { againstFamilies } from '../core/rosterDiscoveryScope'
import { matchesSearch } from '../core/text'
import { tournamentEventSize } from '../core/tournamentDiscovery'
import { app } from './app'
import { armySummariesFor, playedSummariesFor, type SummaryReading } from './armySummaries'
import { matchesTournamentSearch } from './tournamentDiscoveryPage'

/** How long one read of every public roster serves every reader's counts; a roster saved meanwhile counts after it. */
const COMMUNITY_HOLD_MS = 60_000
/** The most public rosters counted, in the largest pages; past it the counts are left out rather than undercounted. */
const COMMUNITY_PAGES = 400

type Faction = NonNullable<Awaited<ReturnType<ReturnType<typeof app>['factionIndexFor']>>>['factions'][number]
type CommunityRow = DiscoverRow & { ownerId: string }

let communityHeld: { until: number; rows: Promise<CommunityRow[] | null> } | null = null
let communityRead: CommunityRow[] | null = null
/** Each tournament list's units as the loadout filters read them, kept while the import that read it is served. */
const tournamentLoadouts = new WeakMap<object, ReturnType<typeof readLoadout>>()

const named = (faction: Faction | undefined, detachmentIds: readonly string[]) => [
  faction?.displayName,
  ...(faction?.detachments.filter(({ id }) => detachmentIds.includes(id)).map(({ name }) => name) ?? []),
]

async function readCommunity(indexed: ReadonlyMap<string, Faction>, reading: SummaryReading): Promise<CommunityRow[] | null> {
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
      reading,
    )
    for (const [index, { summary, owner }] of rosters.entries()) {
      // A list a warm-up left unpriced counts from the first read a reader makes.
      const priced = summaries[index]
      if (!priced) continue
      const { points, problem, fielded: built } = priced
      const words = [summary.name, owner.name, ...named(indexed.get(summary.catalogueId), summary.detachmentIds)]
      rows.push({
        source: 'community',
        ownerId: owner.id,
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

function communityRows(indexed: ReadonlyMap<string, Faction>, reading: SummaryReading) {
  const now = Date.now()
  if (!communityHeld || communityHeld.until <= now) {
    const rows = readCommunity(indexed, reading)
    communityHeld = { until: now + COMMUNITY_HOLD_MS, rows }
    rows.then(
      (read) => {
        communityRead = read
      },
      () => {
        if (communityHeld?.rows === rows) communityHeld = null
      },
    )
  }
  // Only the first read keeps a reader waiting; after it, the last finished read answers while the next is made.
  return communityRead ?? communityHeld.rows
}

async function playedRows(viewerId: string | null, indexed: ReadonlyMap<string, Faction>, now: number, reading: SummaryReading) {
  const instance = app()
  const armies = await instance.service.battleFeedService.everyPlayedArmy(viewerId, await instance.battleFactionsFor())
  if (!armies) return null
  const summaries = await playedSummariesFor(armies, viewerId, reading)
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
export async function discoverCountsFor(filter: DiscoverCountsFilter, viewerId: string | null, reading: SummaryReading = {}) {
  const factions = (await app().factionIndexFor())?.factions ?? []
  const indexed = byId(factions)
  const now = Date.now()
  const [community, played] = await Promise.all([communityRows(indexed, reading), playedRows(viewerId, indexed, now, reading)])
  if (!community || !played) return null
  const rows = [...community.filter((row) => row.ownerId !== viewerId), ...played, ...tournamentRows(indexed)]
  const read = filter.against ? { ...filter, against: againstFamilies(filter.against, factions) } : filter
  return discoverCounts(rows, read, indexed, now)
}
