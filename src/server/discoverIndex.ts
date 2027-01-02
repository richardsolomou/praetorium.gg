import { setImmediate as yieldToEventLoop } from 'node:timers/promises'
import type { ArmySummary } from '../core/armySummaries'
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
import { recordBand } from '../core/tournamentRecord'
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
import type { WinningList } from './winningLists'
import { priceRevisionFor } from './storedRosterPrices'

/** A roster saved during the hold counts after it. */
const COMMUNITY_HOLD_MS = 60_000
/** The most public rosters counted; past it the counts are left out rather than undercounted. */
const COMMUNITY_MAX = 20_000
const OWNERS_BATCH = 500
/** Counting a slice takes a few milliseconds, then other requests get a turn. */
const COUNT_SLICE = 2_000

type Faction = NonNullable<Awaited<ReturnType<ReturnType<typeof app>['factionIndexFor']>>>['factions'][number]
type CommunityRow = DiscoverRow & { ownerId: string; name: string; inRange: boolean }
/**
 * `whole` is false when the read stopped at its cap, leaving only the most recently saved rows; a warm-up leaves some
 * rows unpriced, which Discover counts from a reader's read.
 */
type CommunityRead = { rows: CommunityRow[]; whole: boolean; capped: boolean }
type PlayedRow = DiscoverRow & { seated: readonly string[] }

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

type ReadRoster = Awaited<ReturnType<ReturnType<typeof app>['service']['rosterService']['discoverableRosters']>>[number]
/** Kept from one read to the next with the fingerprint its summary is stored under. */
type KeptRoster = Omit<ReadRoster['priceable'], 'picks'> & {
  userId: string
  /** From `discoverableRosterVersions`. */
  version: string
  fingerprint: string | null
  /** `fingerprintedUnder` when `fingerprint` was made. */
  under: string
}
let keptRosters: ReadonlyMap<string, KeptRoster> = new Map()

/** Counting keeps what it reads of each row, so an unchanged list keeps its row from one read to the next. */
const communityRowsKept = new WeakMap<
  KeptRoster,
  { ownerName: string; faction: Faction | undefined; summary: ArmySummary; row: CommunityRow }
>()

const listingOf = ({ id, userId, catalogueId }: Pick<KeptRoster, 'id' | 'userId' | 'catalogueId'>) => ({
  id,
  userId,
  battleId: null,
  catalogueId,
})

/**
 * Reading and parsing thousands of rosters is most of a read's work, so only those whose row changed, or with no stored
 * summary, are read whole; the summaries are looked up each time, so one stored again counts, and one a warm-up leaves
 * unpriced is null.
 */
async function summarisedRosters(listed: readonly { id: string; version: string }[], reading: SummaryReading) {
  const { rosterService } = app().service
  const versions = await versionsNow()
  const revisions = new Map<string, string>()
  const underNow = (catalogueId: string) => remember(revisions, catalogueId, () => fingerprintedUnder(catalogueId, versions))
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
      const { picks: _picks, ...facts } = priceable
      const listing = listingOf({ ...facts, userId })
      const under = underNow(facts.catalogueId)
      const fingerprint = fingerprintOf({ listing, priceable }, versions)
      return { roster: { ...facts, userId, version: versionOf.get(facts.id)!, fingerprint, under }, listing, priceable, whole: true }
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
  const rowOf = (roster: KeptRoster, ownerName: string, faction: Faction | undefined, summary: ArmySummary): CommunityRow => {
    const known = communityRowsKept.get(roster)
    if (known?.ownerName === ownerName && known.faction === faction && known.summary === summary) return known.row
    const { name, catalogueId, detachmentIds, limit, disposition } = roster
    const words = [name, ownerName, ...named(faction, detachmentIds)]
    const row: CommunityRow = {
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
    }
    communityRowsKept.set(roster, { ownerName, faction, summary, row })
    return row
  }
  for (const { roster, summary } of rosters) {
    const owner = owners.get(roster.userId)
    if (!owner) continue
    // A list a warm-up left unpriced counts from the first read a reader makes.
    if (!summary) {
      whole = false
      continue
    }
    rows.push(rowOf(roster, owner.name, factionOf(roster.catalogueId), summary))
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
 * Less the battles this reader sat in; one read serves every reader for a minute and never after, so a deleted battle
 * or a seat claimed since counts as it is now once the minute is over.
 */
async function playedRows(viewerId: string | null, indexed: ReadonlyMap<string, Faction>) {
  const held = await playedHeld.read(() => readPlayed(indexed))
  if (!held) return null
  return { rows: held.value.filter(({ seated }) => !(viewerId && seated.includes(viewerId))), until: held.until }
}

type PlayedArmy = Parameters<typeof storedPlayedSummaries>[0][number]
/**
 * A summary stored under an unchanged fingerprint is never rewritten, as a roster's can be (`currentSummariesRecheck`), so it
 * is kept from one read to the next while the army, and so its battle's revision, and its prices stay the same.
 */
const keptPlayed = new WeakMap<PlayedArmy, { prices: string | null; summary: ArmySummary }>()
const playedRowsKept = new WeakMap<PlayedArmy, { faction: Faction | undefined; summary: ArmySummary | undefined; row: PlayedRow }>()

async function playedSummaries(armies: readonly PlayedArmy[], pricesOf: (catalogueId: string) => string | null) {
  const held = armies.map((army) => {
    const kept = keptPlayed.get(army)
    return kept?.prices === pricesOf(army.copied.catalogueId) ? kept.summary : undefined
  })
  const unread = held.flatMap((summary, index) => (summary ? [] : [index]))
  const read = unread.length ? await storedPlayedSummaries(unread.map((index) => armies[index]!)) : []
  for (const [at, index] of unread.entries()) {
    const army = armies[index]!
    const summary = read[at]
    held[index] = summary
    if (summary) keptPlayed.set(army, { prices: pricesOf(army.copied.catalogueId), summary })
  }
  return held
}

/**
 * Takes no battle log and prices nothing, so an army the summaries job has not reached counts under every filter its
 * digest answers and under none that needs its price, legality or units.
 */
async function readPlayed(indexed: ReadonlyMap<string, Faction>) {
  const instance = app()
  const rows: PlayedRow[] = []
  const prices = new Map<string, string | null>()
  const pricesOf = (catalogueId: string) => remember(prices, catalogueId, () => priceRevisionFor(catalogueId))
  for await (const { armies: walked } of instance.service.battleFeedService.playedArmyPages(await instance.battleFactionsFor())) {
    const summaries = await playedSummaries(
      walked.map(({ army }) => army),
      pricesOf,
    )
    const factionOf = await listFactionsFor(
      indexed,
      walked.flatMap(({ army }) => [army.catalogueId, army.copied.catalogueId]),
    )
    for (const [index, { army, seated }] of walked.entries()) {
      const summary = summaries[index]
      const faction = factionOf(army.catalogueId) ?? factionOf(army.copied.catalogueId)
      const known = playedRowsKept.get(army)
      if (known && known.faction === faction && known.summary === summary) {
        rows.push(known.row)
        continue
      }
      const row: PlayedRow = {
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
        // A search alone reads no date, so the time is never asked for.
        matches: (q) => matchesPlayedArmy(army, { q }, 0, faction?.displayName),
        seated,
      }
      playedRowsKept.set(army, { faction, summary, row })
      rows.push(row)
    }
  }
  return rows
}

let tournamentRowsKept: { lists: readonly WinningList[]; indexed: ReadonlyMap<string, Faction>; rows: DiscoverRow[] } | null = null

function tournamentRows(indexed: ReadonlyMap<string, Faction>) {
  const lists = app().winningLists.lists().lists ?? []
  if (tournamentRowsKept?.lists === lists && tournamentRowsKept.indexed === indexed) return tournamentRowsKept.rows
  const rows = lists.map((list): DiscoverRow => ({
    source: 'tournament',
    catalogueId: list.catalogueId,
    familyId: list.familyId,
    detachmentIds: list.detachmentIds,
    units: list.fielded,
    limit: list.limit,
    disposition: list.disposition,
    points: list.points,
    problem: list.problem,
    record: recordBand(list.record),
    players: tournamentEventSize(list.event.players),
    matches: (q) => matchesTournamentSearch(list, indexed.get(list.catalogueId), q),
  }))
  tournamentRowsKept = { lists, indexed, rows }
  return rows
}

/** In slices, so counting thousands of lists never holds up other requests. */
async function countInSlices<Row, Counts>(rows: readonly Row[], count: (slice: readonly Row[]) => Counts) {
  const counted = [count(rows.slice(0, COUNT_SLICE))]
  for (let at = COUNT_SLICE; at < rows.length; at += COUNT_SLICE) {
    await yieldToEventLoop()
    counted.push(count(rows.slice(at, at + COUNT_SLICE)))
  }
  return counted
}

/**
 * Null while the public rosters are too many to count whole, or when the battles' read this reader joined, or the
 * counting, finished after its minute.
 */
export async function discoverCountsFor(filter: DiscoverCountsFilter, viewerId: string | null, reading: SummaryReading = {}) {
  const factions = (await app().factionIndexFor())?.factions ?? []
  const indexed = await listedFactions(factions)
  const now = Date.now()
  const { rows, whole, until } = await discoverRowsFor(viewerId, indexed, reading)
  if (!whole) return null
  const read = filter.against ? { ...filter, against: againstFamilies(filter.against, factions) } : filter
  const counted = await countInSlices(rows, (slice) => discoverCounts(slice, read, indexed, now))
  return Date.now() < until ? addDiscoverCounts(counted) : null
}

/**
 * `whole` is false while the public rosters are too many, or when the battles' read finished after its minute, which
 * ends at `until`; a reader that can do with some rows, such as wishlist suggestions, takes them either way.
 */
export async function discoverRowsFor(viewerId: string | null, indexed: ReadonlyMap<string, Faction>, reading: SummaryReading = {}) {
  const [community, played] = await Promise.all([communityRows(indexed, reading), playedRows(viewerId, indexed)])
  // The community read can outlast the Played read's minute, so the Played rows are checked against it once more.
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
 * Read as each tab's own feed reads them, whether or not the lists spend their points; null while they cannot all be
 * counted, as the public rosters are too many, a warm-up left one unpriced, or a read finished after its minute.
 */
export async function rosterViewCountsFor(filter: RosterViewCountsFilter, viewerId: string | null): Promise<RosterViewCounts | null> {
  const factions = (await app().factionIndexFor())?.factions ?? []
  const indexed = await listedFactions(factions)
  const now = Date.now()
  if (filter.view === 'played') {
    const played = await playedRows(viewerId, indexed)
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
