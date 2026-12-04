import { byId } from '../core/collections'
import { discoverCounts, type DiscoverCountsFilter, type DiscoverRow } from '../core/discoverCounts'
import { matchesPlayedArmy } from '../core/playedArmies'
import { ROSTER_DISCOVERY_MAX_PAGE_SIZE, type RosterDiscoveryCursor, rosterVersionKey, spendsItsPoints } from '../core/rosterDiscovery'
import { againstFamilies } from '../core/rosterDiscoveryScope'
import { matchesSearch } from '../core/text'
import { tournamentEventSize } from '../core/tournamentDiscovery'
import { app } from './app'
import { armySummariesFor, playedSummariesFor, type SummaryReading } from './armySummaries'
import { matchesTournamentSearch } from './tournamentDiscoveryPage'
import { HeldRead } from './heldRead'
import { reportServerFailure } from './serverTelemetry'

/** How long one read of every public roster serves every reader's counts; a roster saved meanwhile counts after it. */
const COMMUNITY_HOLD_MS = 60_000
/** The most public rosters counted, in the largest pages; past it the counts are left out rather than undercounted. */
const COMMUNITY_PAGES = 400

type Faction = NonNullable<Awaited<ReturnType<ReturnType<typeof app>['factionIndexFor']>>>['factions'][number]
type CommunityRow = DiscoverRow & { version: string; ownerId: string; inRange: boolean }
type PlayedRow = DiscoverRow & { seated: readonly string[] }

/** How long one priced read of the newest battles' armies serves every reader's counts, as the community read does. */
const PLAYED_HOLD_MS = 60_000
/** `warmGaps`: a warm-up read priced only the loaded rules versions and left some armies out. */
type PlayedRead = { rows: PlayedRow[]; partial: boolean; warmGaps: boolean }
const playedHeld = new HeldRead<PlayedRead>(PLAYED_HOLD_MS)

let communityHeld: { until: number; rows: Promise<CommunityRow[] | null> } | null = null
let communityRead: CommunityRow[] | null = null
/** When `communityRead` started: its prices are that old, so it stops answering two holds on, and a slower read never replaces it. */
let communityReadAt = 0

/**
 * The last finished read while it started under two holds ago. A points update can move a list across its range at the
 * same version, so the exclusions stop trusting a read whose refreshes keep failing or run slow.
 */
const freshCommunityRead = () => (communityRead && Date.now() - communityReadAt <= 2 * COMMUNITY_HOLD_MS ? communityRead : null)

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
        version: rosterVersionKey(summary.id, summary.updatedAt),
        ownerId: owner.id,
        inRange: spendsItsPoints(points, summary),
        catalogueId: summary.catalogueId,
        detachmentIds: summary.detachmentIds,
        units: built,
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
        if (now < communityReadAt) return
        communityRead = read
        communityReadAt = now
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

/**
 * The newest public battles' armies as Discover counts them, less those of battles this reader sat in, and whether older
 * battles were left out. Pricing reads every army's battle log, so one read serves every reader for a minute and never
 * after: a deleted or reopened battle, or a seat claimed since, counts as it is now once the minute is over, a read that
 * finishes after its minute counts no Played army (`partial`), and a failed read leaves nothing behind. A reader who
 * joined a warm-up that left armies unpriced waits for one shared read of their own.
 */
async function playedRows(viewerId: string | null, indexed: ReadonlyMap<string, Faction>, now: number, reading: SummaryReading) {
  const make = () => readPlayed(indexed, now, reading)
  const keep = (held: PlayedRead) => Boolean(reading.warm) || !held.warmGaps
  let held = await playedHeld.read(make, keep)
  if (held && !keep(held.value)) held = await playedHeld.read(make, keep)
  if (!held) return { rows: [], partial: true, until: Infinity }
  const { rows, partial } = held.value
  return { rows: rows.filter(({ seated }) => !(viewerId && seated.includes(viewerId))), partial, until: held.until }
}

async function readPlayed(indexed: ReadonlyMap<string, Faction>, now: number, reading: SummaryReading) {
  const instance = app()
  const { armies: walked, partial } = await instance.service.battleFeedService.newestPlayedArmies(await instance.battleFactionsFor())
  const armies = walked.map(({ army }) => army)
  const summaries = await playedSummariesFor(armies, null, reading)
  const rows = armies.flatMap((army, index): PlayedRow[] => {
    const summary = summaries[index]
    if (!summary) return []
    const { points, problem, fielded: built } = summary
    const faction = indexed.get(army.catalogueId) ?? indexed.get(army.copied.catalogueId)
    return [
      {
        source: 'played',
        catalogueId: army.copied.catalogueId,
        familyId: army.copied.familyId,
        detachmentIds: army.copied.detachmentIds,
        units: built,
        limit: army.limit,
        disposition: army.disposition,
        points,
        problem,
        result: army.outcome.result,
        against: army.against,
        playedAt: army.playedAt,
        matches: (q) => matchesPlayedArmy(army, { q }, now, faction?.displayName),
        seated: walked[index]!.seated,
      },
    ]
  })
  return { rows, partial, warmGaps: Boolean(reading.warm) && rows.length < armies.length }
}

function tournamentRows(indexed: ReadonlyMap<string, Faction>) {
  return (app().winningLists.lists().lists ?? []).map((list): DiscoverRow => ({
    source: 'tournament',
    catalogueId: list.catalogueId,
    familyId: list.familyId,
    detachmentIds: list.detachmentIds,
    units: list.fielded,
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
 * this reader: other players' public rosters, battles they did not sit in, and tournament lists. Null while the public
 * rosters are too many to count whole. Past the battles a priced read takes, Played counts the newest ones and the answer
 * says it is `partial`.
 */
export async function discoverCountsFor(filter: DiscoverCountsFilter, viewerId: string | null, reading: SummaryReading = {}) {
  const factions = (await app().factionIndexFor())?.factions ?? []
  const indexed = byId(factions)
  const now = Date.now()
  const [community, fetched] = await Promise.all([communityRows(indexed, reading), playedRows(viewerId, indexed, now, reading)])
  if (!community) return null
  // The community read can outlast the Played read's minute, so the Played rows are checked against it once more here.
  const played = Date.now() < fetched.until ? fetched : { rows: [], partial: true }
  // Counted as Discover shows them: only community lists that spend their points.
  const rows = [...community.filter((row) => row.inRange && row.ownerId !== viewerId), ...played.rows, ...tournamentRows(indexed)]
  const read = filter.against ? { ...filter, against: againstFamilies(filter.against, factions) } : filter
  const counts = discoverCounts(rows, read, indexed, now)
  return played.partial ? { ...counts, partial: true as const } : counts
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
    .then((index) => communityRows(byId(index?.factions ?? []), {}))
    // `communityRows` reports a failed read itself.
    .catch(() => undefined)
  const read = freshCommunityRead()
  return read && new Set(read.flatMap((row) => (row.inRange ? [] : [row.version])))
}
