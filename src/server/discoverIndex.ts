import { setImmediate as yieldToEventLoop } from 'node:timers/promises'
import { ARMY_SUMMARIES_MAX, type ArmySummary, playedListing } from '../core/armySummaries'
import { chunks, remember } from '../core/collections'
import {
  addDiscoverCounts,
  addRosterViewCounts,
  discoverCounts,
  type DiscoverCountsFilter,
  type DiscoverRow,
  rosterViewCounts,
  type RosterViewCounts,
  type RosterViewCountsFilter,
} from '../core/discoverCounts'
import { matchesPlayedArmy } from '../core/playedArmies'
import { discoverySearch, ROSTER_DISCOVERY_MAX_PAGE_SIZE, spendsItsPoints } from '../core/rosterDiscovery'
import { againstFamilies, namedArmyIds } from '../core/rosterDiscoveryScope'
import { matchesSearch } from '../core/text'
import { tournamentEventSize } from '../core/tournamentDiscovery'
import { app } from './app'
import {
  armySummariesFor,
  fingerprintedUnder,
  fingerprintOf,
  storedPlayedSummaries,
  storedSummaries,
  type SummaryReading,
  versionsNow,
} from './armySummaries'
import { matchesTournamentSearch } from './tournamentDiscoveryPage'
import { HeldRead } from './heldRead'
import { listedFactions, listFactionsFor } from './listFactions'
import { reportServerFailure } from './serverTelemetry'

/** How long one read of every public roster serves every reader's counts; a roster saved meanwhile counts after it. */
const COMMUNITY_HOLD_MS = 60_000
/** The most public rosters counted; past it the counts are left out rather than undercounted. */
const COMMUNITY_MAX = 20_000
/** The owners named in one read. */
const OWNERS_BATCH = 500
/** The lists counted before other requests get a turn, which takes a few milliseconds. */
const COUNT_SLICE = 2_000

type Faction = NonNullable<Awaited<ReturnType<ReturnType<typeof app>['factionIndexFor']>>>['factions'][number]
type CommunityRow = DiscoverRow & { ownerId: string; name: string; inRange: boolean }
/**
 * The public rosters read, whether each was priced (a warm-up leaves some unpriced, which Discover counts from a reader's read),
 * and whether the read stopped at its cap with more left, so the rows are only the most recently saved.
 */
type CommunityRead = { rows: CommunityRow[]; whole: boolean; capped: boolean }
type PlayedRow = DiscoverRow & { seated: readonly string[] }

/** How long one read of every public battle's armies serves every reader's counts, as the community read does. */
const PLAYED_HOLD_MS = 60_000
const playedHeld = new HeldRead<PlayedRow[]>(PLAYED_HOLD_MS)

let communityHeld: { until: number; rows: Promise<CommunityRead | null> } | null = null
let communityRead: CommunityRead | null = null
/** When the read in `communityRead` started, so a slower read never replaces a newer one. */
let communityReadAt = 0

const named = (
  faction: { displayName: string; detachments: readonly { id: string; name: string }[] } | undefined,
  detachmentIds: readonly string[],
) => [faction?.displayName, ...(faction?.detachments.filter(({ id }) => detachmentIds.includes(id)).map(({ name }) => name) ?? [])]

/** What counting reads of a public roster, kept from one read to the next with the fingerprint its summary is stored under. */
type KeptRoster = Pick<DiscoverRow, 'catalogueId' | 'detachmentIds' | 'limit' | 'disposition'> & {
  id: string
  userId: string
  name: string
  pointsBudget: number | null
  /** The version of the row it was read from (`discoverableRosterVersions`). */
  version: string
  fingerprint: string | null
  /** `fingerprintedUnder` when `fingerprint` was made. */
  under: string
}
let keptRosters: ReadonlyMap<string, KeptRoster> = new Map()

/** `fingerprintedUnder`, worked out once for each catalogue a read meets. */
function fingerprintsUnder(versions: Awaited<ReturnType<typeof versionsNow>>) {
  const revisions = new Map<string, string>()
  return (catalogueId: string) => remember(revisions, catalogueId, () => fingerprintedUnder(catalogueId, versions))
}

const listingOf = ({ id, userId, catalogueId }: KeptRoster) => ({ id, userId, battleId: null, catalogueId })

/**
 * Each listed roster with its summary now, null for one a warm-up leaves unpriced. Reading and parsing thousands of
 * rosters is most of a read's work, so only those whose row changed since the last read, or with no stored summary for
 * their fingerprint, are read whole. The summaries themselves are looked up each time, so one stored again counts.
 */
async function summarisedRosters(listed: readonly { id: string; version: string }[], reading: SummaryReading) {
  const { rosterService } = app().service
  const versions = await versionsNow()
  const underNow = fingerprintsUnder(versions)
  const found = new Map<string, { roster: KeptRoster; summary: ArmySummary | null }>()
  const kept = listed.flatMap(({ id, version }) => {
    const roster = keptRosters.get(id)
    return roster?.version === version && roster.under === underNow(roster.catalogueId) ? [roster] : []
  })
  const stored = await storedSummaries(
    kept.map((roster) => ({ listing: listingOf(roster), fingerprint: roster.fingerprint })),
    versions,
  )
  for (const [index, roster] of kept.entries()) if (stored[index]) found.set(roster.id, { roster, summary: stored[index] })
  const unread = listed.filter(({ id }) => !found.has(id))
  const versionOf = new Map(unread.map(({ id, version }) => [id, version]))
  for (const batch of chunks(unread, ROSTER_DISCOVERY_MAX_PAGE_SIZE)) {
    const lists = (await rosterService.discoverableRosters(batch.map(({ id }) => id))).map(({ userId, priceable }) => {
      const { id, name, catalogueId, detachmentIds, limit, disposition, pointsBudget } = priceable
      const listing = { id, userId, battleId: null, catalogueId }
      const under = underNow(catalogueId)
      const fingerprint = fingerprintOf({ listing, priceable }, versions)
      const version = versionOf.get(id)!
      const roster = { id, userId, name, catalogueId, detachmentIds, limit, disposition, pointsBudget, version, fingerprint, under }
      return { roster, listing, priceable, whole: true }
    })
    const summaries = await armySummariesFor(lists, reading)
    for (const [index, { roster }] of lists.entries()) found.set(roster.id, { roster, summary: summaries[index] ?? null })
  }
  keptRosters = new Map([...found].map(([id, { roster }]) => [id, roster]))
  return listed.flatMap(({ id }) => found.get(id) ?? [])
}

async function readCommunity(indexed: ReadonlyMap<string, Faction>, reading: SummaryReading): Promise<CommunityRead | null> {
  const listed = await app().service.rosterService.discoverableRosterVersions()
  const rosters = await summarisedRosters(listed.slice(0, COMMUNITY_MAX), reading)
  // Read every time, as a player can change their name or delete their account without touching a roster.
  const owners = new Map<string, { name: string }>()
  for (const ids of chunks([...new Set(rosters.map(({ roster }) => roster.userId))], OWNERS_BATCH))
    for (const [id, owner] of await app().repository.profilesByIds(ids)) owners.set(id, owner)
  const factionOf = await listFactionsFor(
    indexed,
    rosters.map(({ roster }) => roster.catalogueId),
  )
  const rows: CommunityRow[] = []
  let whole = true
  for (const { roster, summary } of rosters) {
    const owner = owners.get(roster.userId)
    if (!owner) continue
    // A list a warm-up left unpriced counts from the first read a reader makes.
    if (!summary) {
      whole = false
      continue
    }
    const { name, catalogueId, detachmentIds, limit, disposition } = roster
    const words = [name, owner.name, ...named(factionOf(catalogueId), detachmentIds)]
    rows.push({
      source: 'community',
      ownerId: roster.userId,
      name,
      inRange: spendsItsPoints(summary.points, roster),
      catalogueId,
      detachmentIds,
      units: summary.fielded,
      limit,
      disposition,
      points: summary.points,
      problem: summary.problem,
      matches: (q) => words.some((word) => word !== undefined && matchesSearch(word, q)),
    })
  }
  // Too many to count, but the most recent still serve a reader that can do with some, such as wishlist suggestions.
  const capped = listed.length > COMMUNITY_MAX
  return { rows, whole: whole && !capped, capped }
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
 * Every public battle's armies as Discover counts them, less those of battles this reader sat in. One read serves every
 * reader for a minute and never after: a deleted or reopened battle, or a seat claimed since, counts as it is now once the
 * minute is over, a read that finishes after its minute answers null, and a failed read leaves nothing behind.
 */
async function playedRows(viewerId: string | null, indexed: ReadonlyMap<string, Faction>, now: number) {
  const held = await playedHeld.read(() => readPlayed(indexed, now))
  if (!held) return null
  return { rows: held.value.filter(({ seated }) => !(viewerId && seated.includes(viewerId))), until: held.until }
}

/** A battle's army's stored summary, kept from one read to the next while its row, its battle and its prices stand. */
type KeptSummary = { version: string; revision: number; under: string; summary: ArmySummary }
let keptPlayed: ReadonlyMap<string, KeptSummary> = new Map()

/** `storedPlayedSummaries` of these armies, reading the units of only those stored since the last read. `kept` takes each for the next. */
async function playedSummaries(
  armies: Parameters<typeof storedPlayedSummaries>[0],
  underNow: (catalogueId: string) => string,
  kept: Map<string, KeptSummary>,
) {
  const listings = armies.map((army) => playedListing(army))
  const versionOf = new Map<string, string>()
  for (const batch of chunks(listings, ARMY_SUMMARIES_MAX))
    for (const { key, version } of await app().repository.armySummaryVersions(batch.map(({ id, userId }) => ({ key: id, userId }))))
      versionOf.set(key, version)
  const summaries = listings.map(({ id, revision, catalogueId }) => {
    const held = keptPlayed.get(id)
    const stands = held?.version === versionOf.get(id) && held?.revision === revision && held.under === underNow(catalogueId)
    return stands ? held.summary : undefined
  })
  const unread = listings.flatMap(({ id }, index) => (!summaries[index] && versionOf.has(id) ? [index] : []))
  const read = unread.length ? await storedPlayedSummaries(unread.map((index) => armies[index]!)) : []
  for (const [at, index] of unread.entries()) summaries[index] = read[at]
  for (const [index, { id, revision, catalogueId }] of listings.entries()) {
    const summary = summaries[index]
    if (summary) kept.set(id, { version: versionOf.get(id)!, revision, under: underNow(catalogueId), summary })
  }
  return summaries
}

/**
 * Each public battle's army as a row, priced from its stored summary (`playedSummaries`), so the read takes no
 * battle log and prices nothing. An army the summaries job has not reached yet counts as unpriced: under every filter
 * its digest answers, and under none that needs its price, legality or units, whether it asks for a value or excludes one.
 */
async function readPlayed(indexed: ReadonlyMap<string, Faction>, now: number) {
  const instance = app()
  const rows: PlayedRow[] = []
  const underNow = fingerprintsUnder(await versionsNow())
  const kept = new Map<string, KeptSummary>()
  // Past the shared feed cache, which a battle turned private without a battle signal, such as one whose seat became a
  // practice opponent, could otherwise outlive into this read's minute.
  for await (const { armies: walked } of instance.service.battleFeedService.playedArmyPages(await instance.battleFactionsFor(), false)) {
    const summaries = await playedSummaries(
      walked.map(({ army }) => army),
      underNow,
      kept,
    )
    const factionOf = await listFactionsFor(
      indexed,
      walked.flatMap(({ army }) => [army.catalogueId, army.copied.catalogueId]),
    )
    for (const [index, { army, seated }] of walked.entries()) {
      const summary = summaries[index]
      const faction = factionOf(army.catalogueId) ?? factionOf(army.copied.catalogueId)
      rows.push({
        source: 'played',
        catalogueId: army.copied.catalogueId,
        familyId: army.copied.familyId,
        detachmentIds: army.copied.detachmentIds,
        units: summary?.fielded ?? [],
        limit: army.limit,
        disposition: army.disposition,
        points: summary?.points ?? null,
        problem: summary?.problem ?? null,
        result: army.outcome.result,
        against: army.against,
        playedAt: army.playedAt,
        matches: (q) => matchesPlayedArmy(army, { q }, now, faction?.displayName),
        seated,
      })
    }
  }
  keptPlayed = kept
  return rows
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

/** What `count` makes of each slice of the rows, so counting thousands of lists never holds up other requests. */
async function countInSlices<Row, Counts>(rows: readonly Row[], count: (slice: readonly Row[]) => Counts) {
  const counted = [count(rows.slice(0, COUNT_SLICE))]
  for (let at = COUNT_SLICE; at < rows.length; at += COUNT_SLICE) {
    await yieldToEventLoop()
    counted.push(count(rows.slice(at, at + COUNT_SLICE)))
  }
  return counted
}

/**
 * How many lists Discover holds under each value of each filter beside the others in use, over every list it could show
 * this reader: other players' public rosters, battles they did not sit in, and tournament lists. Null while the public
 * rosters are too many to count whole, or when the battles' read this reader joined, or the counting, finished after its
 * minute.
 */
export async function discoverCountsFor(filter: DiscoverCountsFilter, viewerId: string | null, reading: SummaryReading = {}) {
  const factions = (await app().factionIndexFor())?.factions ?? []
  const indexed = await listedFactions(factions)
  const now = Date.now()
  const { rows, whole, until } = await discoverRowsFor(viewerId, indexed, reading, now)
  if (!whole) return null
  const read = filter.against ? { ...filter, against: againstFamilies(filter.against, factions) } : filter
  const counted = await countInSlices(rows, (slice) => discoverCounts(slice, read, indexed, now))
  return Date.now() < until ? addDiscoverCounts(counted) : null
}

/**
 * Every list Discover could show this reader, as `discoverCountsFor` counts them, and whether that is all of them: false
 * while the public rosters are too many to read whole, or when the battles' read this reader joined finished after its
 * minute, which ends at `until`. A reader that can do with some of them, such as wishlist suggestions, takes the rows
 * either way.
 */
export async function discoverRowsFor(
  viewerId: string | null,
  indexed: ReadonlyMap<string, Faction>,
  reading: SummaryReading = {},
  now = Date.now(),
) {
  const [community, played] = await Promise.all([communityRows(indexed, reading), playedRows(viewerId, indexed, now)])
  // The community read can outlast the Played read's minute, so the Played rows are checked against it once more here.
  const playedCurrent = played && Date.now() < played.until ? played.rows : null
  // As Discover shows them: only community lists that spend their points.
  const rows: DiscoverRow[] = [
    ...(community?.rows.filter((row) => row.inRange && row.ownerId !== viewerId) ?? []),
    ...(playedCurrent ?? []),
    ...tournamentRows(indexed),
  ]
  return { rows, whole: Boolean(community && !community.capped && playedCurrent), until: played?.until ?? 0 }
}

/**
 * How many lists the Friends, Public or Played tab holds under each value of each filter beside the others in use, over
 * every list that tab could show this reader, read as its own feed reads them: public rosters of the reader's friends, or
 * of anybody but the reader, whether or not they spend their points, and armies of battles the reader did not sit in.
 * Null while those lists cannot all be counted: the public rosters are too many, a warm-up left one unpriced, or the
 * battles' read this reader joined, or the counting of it, finished after its minute.
 */
export async function rosterViewCountsFor(filter: RosterViewCountsFilter, viewerId: string | null): Promise<RosterViewCounts | null> {
  const factions = (await app().factionIndexFor())?.factions ?? []
  const indexed = await listedFactions(factions)
  const now = Date.now()
  if (filter.view === 'played') {
    const played = await playedRows(viewerId, indexed, now)
    const read = filter.against ? { ...filter, against: againstFamilies(filter.against, factions) } : filter
    if (!played) return null
    const counted = await countInSlices(played.rows, (slice) => rosterViewCounts(slice, read, indexed, now))
    return Date.now() < played.until ? addRosterViewCounts(filter.view, counted) : null
  }
  if (filter.view === 'friends' && !viewerId) return null
  const { q } = filter
  const [community, friends, namedOwnerIds] = await Promise.all([
    communityRows(indexed, {}),
    filter.view === 'friends' ? app().service.socialService.friendships(viewerId!) : null,
    q ? app().service.rosterService.ownerIdsNamed(q, viewerId) : [],
  ])
  if (!community?.whole) return null
  const friendIds = friends && new Set(friends.friends.map(({ id }) => id))
  const found = discoverySearch({ q, namedOwnerIds, ...(q ? namedArmyIds(q, factions) : {}) })
  const rows = community.rows
    .filter(({ ownerId }) => (friendIds ? friendIds.has(ownerId) : ownerId !== viewerId))
    .map((row) => ({ ...row, matches: () => found(row) }))
  return addRosterViewCounts(filter.view, await countInSlices(rows, (slice) => rosterViewCounts(slice, filter, indexed, now)))
}
