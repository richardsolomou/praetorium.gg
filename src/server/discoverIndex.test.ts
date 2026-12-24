import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { discoverCountsSchema, rosterViewCountsSchema } from '../core/discoverCounts'

const mocks = vi.hoisted(() => ({
  pages: vi.fn(),
  stored: vi.fn(),
  summaryVersions: vi.fn(),
  under: vi.fn(),
  lists: vi.fn(),
  versions: vi.fn(),
  community: vi.fn(),
  owners: vi.fn(),
  kept: vi.fn(),
  priced: vi.fn(),
  friends: vi.fn(),
  named: vi.fn(),
}))
vi.mock('./app', () => ({
  app: () => ({
    factionIndexFor: async () => ({ factions: [] }),
    battleFactionsFor: async () => [],
    factionFor: async () => null,
    service: {
      rosterService: { discoverableRosterVersions: mocks.versions, discoverableRosters: mocks.community, ownerIdsNamed: mocks.named },
      battleFeedService: { playedArmyPages: mocks.pages },
      socialService: { friendships: mocks.friends },
    },
    winningLists: { lists: mocks.lists },
    repository: { profilesByIds: mocks.owners, armySummaryVersions: mocks.summaryVersions },
  }),
}))
vi.mock('./armySummaries', () => ({
  armySummariesFor: mocks.priced,
  storedPlayedSummaries: mocks.stored,
  storedSummaries: mocks.kept,
  versionsNow: async () => () => 'current',
  fingerprintedUnder: mocks.under,
  fingerprintOf: ({ listing }: { listing: { id: string } }) => listing.id,
}))

const army = {
  battle: 'battle',
  battleId: 'battle-id',
  revision: 1,
  player: { id: 'alice' },
  catalogueId: 'necrons',
  copied: { catalogueId: 'necrons', familyId: 'necrons', detachmentIds: [] },
  limit: 2000,
  disposition: null,
  outcome: { result: 'won' },
  against: [],
  playedAt: 1,
}
const summary = { points: 1990, problem: null, fielded: [] }
const played = (answer: unknown) => (answer as { source?: Record<string, number> } | null)?.source?.played ?? 0

/** The module as one test reads it, resolved before any request starts. */
async function load(filter: unknown = {}) {
  const { discoverCountsFor } = await import('./discoverIndex')
  return { counts: () => discoverCountsFor(discoverCountsSchema.parse(filter), null) }
}

async function counts(filter?: unknown) {
  return (await load(filter)).counts()
}

beforeEach(() => {
  vi.resetModules()
  vi.useFakeTimers({ now: 1_000_000 })
  mocks.pages.mockReset().mockImplementation(async function* () {
    yield { armies: [{ seated: ['alice', 'bob'], army }] }
  })
  mocks.stored.mockReset().mockResolvedValue([summary])
  mocks.summaryVersions
    .mockReset()
    .mockImplementation(async (lookups: readonly { key: string }[]) => lookups.map(({ key }) => ({ key, version: '1' })))
  mocks.under.mockReset().mockReturnValue('revision')
  mocks.lists.mockReset().mockReturnValue({ lists: [] })
  mocks.versions.mockReset().mockResolvedValue([])
  mocks.owners.mockReset().mockImplementation(async (ids: readonly string[]) => new Map(ids.map((id) => [id, { id, name: id }])))
  mocks.kept.mockReset().mockImplementation(async (lists: readonly unknown[]) => lists.map(() => undefined))
  mocks.community.mockReset().mockResolvedValue([])
  mocks.priced.mockReset().mockImplementation(async (lists: readonly unknown[]) => lists.map(() => summary))
  mocks.friends.mockReset().mockResolvedValue({ friends: [{ id: 'friend' }], incoming: [], outgoing: [] })
  mocks.named.mockReset().mockResolvedValue([])
})
afterEach(() => vi.useRealTimers())

it('counts an army the summaries job has not reached under what its battle says, and under no price', async () => {
  mocks.stored.mockResolvedValue([undefined])
  const { source, faction, result, points, legality } = (await counts())!
  expect({ source, faction, result, points, legality }).toEqual({
    source: { played: 1 },
    faction: { necrons: 1 },
    result: { won: 1 },
    points: {},
    legality: {},
  })
})

it('counts an army the summaries job has not reached under nothing while a filter excludes a points band, legality or unit', async () => {
  mocks.stored.mockResolvedValue([undefined])
  const excluding = await Promise.all(
    [
      { legality: { in: [], out: ['over-limit'] } },
      { points: { in: [], out: ['under-1000'] } },
      { unit: { in: [], out: ['immortals'] } },
    ].map(async (filter) => (await counts(filter))?.faction),
  )
  expect(excluding).toEqual([{}, {}, {}])
})

it('serves no Played counts from an earlier read once its hold is over and the refresh fails', async () => {
  expect(played(await counts())).toBe(1)
  vi.advanceTimersByTime(61_000)
  mocks.summaryVersions.mockRejectedValueOnce(new Error('summaries unavailable'))
  await expect(counts()).rejects.toThrow('summaries unavailable')
})

it('answers no counts when the response leaves after the Played read’s minute, though that read settled within it', async () => {
  const { counts: read } = await load()
  let finish!: (value: unknown) => void
  mocks.versions.mockReturnValueOnce(new Promise((resolve) => (finish = resolve)))
  const answer = read()
  await vi.waitFor(() => expect(mocks.stored).toHaveBeenCalledOnce())
  vi.advanceTimersByTime(61_000)
  finish([])
  expect(await answer).toBeNull()
})

it('answers no counts when the counting ends after the Played read’s minute', async () => {
  const { counts: read } = await load()
  // The tournament lists are taken once the reads are checked against that minute, just before the counting.
  mocks.lists.mockImplementationOnce(() => {
    vi.advanceTimersByTime(61_000)
    return { lists: [] }
  })
  expect(await read()).toBeNull()
  // A search reads the army's name while it counts.
  const slow = { ...army, outcome: { result: 'won', opponents: [] }, detachments: [] }
  Object.defineProperty(slow, 'name', { get: () => (vi.advanceTimersByTime(61_000), 'Slow army') })
  mocks.pages.mockImplementation(async function* () {
    yield { armies: [{ seated: ['alice', 'bob'], army: slow }] }
  })
  expect(await viewCounts({ view: 'played', q: 'slow' })).toBeNull()
})

/** A public roster of `owner`'s, 1,000 points short of its 2,000-point limit unless it says otherwise. */
const roster = (owner: string, name = `${owner}'s list`, points = 1000) => ({
  userId: owner,
  priceable: {
    id: `${owner}-${name}`,
    name,
    catalogueId: 'necrons',
    detachmentIds: [],
    limit: 2000,
    disposition: null,
    pointsBudget: null,
  },
  points,
})

function publicRosters(...rosters: ReturnType<typeof roster>[]) {
  const pointsOf = new Map(rosters.map(({ priceable, points }) => [priceable.id, points]))
  mocks.versions.mockResolvedValue(rosters.map(({ priceable }) => ({ id: priceable.id, version: '1' })))
  mocks.community.mockImplementation(async (ids: readonly string[]) => rosters.filter(({ priceable }) => ids.includes(priceable.id)))
  mocks.priced.mockImplementation(async (lists: readonly { priceable: { id: string } }[]) =>
    lists.map(({ priceable }) => ({ ...summary, points: pointsOf.get(priceable.id)! })),
  )
}

async function viewCounts(filter: unknown, viewerId: string | null = 'viewer') {
  const { rosterViewCountsFor } = await import('./discoverIndex')
  return rosterViewCountsFor(rosterViewCountsSchema.parse(filter), viewerId)
}

it("counts only the viewer's accepted friends' public rosters on Friends", async () => {
  publicRosters(roster('friend'), roster('stranger'), roster('viewer'))
  const answer = await viewCounts({ view: 'friends' })
  expect({ owner: answer?.owner, faction: answer?.faction }).toEqual({ owner: { friend: 1 }, faction: { necrons: 1 } })
  expect(await viewCounts({ view: 'friends' }, null)).toBeNull()
})

it("counts every public roster but the viewer's own on Public, those that do not spend their points included", async () => {
  publicRosters(roster('friend', 'Full', 1990), roster('stranger', 'Half', 1000), roster('viewer'))
  expect((await viewCounts({ view: 'public' }))?.size).toEqual({ '2000': 2 })
})

it('counts every public roster when they take several batches to read and several slices to count', async () => {
  publicRosters(...Array.from({ length: 2_345 }, (_, index) => roster('friend', `List ${index}`, index % 3 ? 1990 : 900)))
  const { points, owner } = (await viewCounts({ view: 'friends', size: { in: ['2000'], out: [] } }))!
  expect({ points, owner }).toEqual({ points: { 'under-1000': 782, '1500-1999': 1563 }, owner: { friend: 2_345 } })
  const answer = await counts({})
  expect({ source: answer?.source, outOf: answer?.outOf?.points }).toEqual({ source: { community: 1_563, played: 1 }, outOf: 1_564 })
})

it('finds rosters by a search as the Public tab does, an owner the account search names included', async () => {
  publicRosters(roster('player-1', 'Alpha'), roster('carol', 'Beta'), roster('dave', 'Zed strike'))
  mocks.named.mockResolvedValue(['player-1'])
  expect((await viewCounts({ view: 'public', q: 'zed' }))?.size).toEqual({ '2000': 2 })
})

it('gives Public no counts while a warm-up left a roster in it unpriced, rather than counting it under none', async () => {
  publicRosters(roster('friend'), roster('stranger'))
  const priced = mocks.priced.getMockImplementation()!
  mocks.priced.mockImplementation(async (lists: readonly unknown[], reading?: { warm?: boolean }) =>
    reading?.warm ? lists.map(() => null) : priced(lists, reading),
  )
  const { discoverCountsFor } = await import('./discoverIndex')
  await discoverCountsFor(discoverCountsSchema.parse({}), null, { warm: true })
  expect(await viewCounts({ view: 'public' })).toBeNull()
})

it('counts Played armies of battles the viewer did not sit in, beside the other filters', async () => {
  expect((await viewCounts({ view: 'played', result: { in: ['lost'], out: [] } }, 'carol'))?.size).toEqual({})
  expect((await viewCounts({ view: 'played' }, 'carol'))?.result).toEqual({ won: 1 })
  expect((await viewCounts({ view: 'played' }, 'alice'))?.result).toEqual({})
})

it('leaves Played choices that need an army the summaries job has not reached uncounted, rather than nought', async () => {
  mocks.stored.mockResolvedValue([undefined])
  const { faction, points, legality, unit } = (await viewCounts({ view: 'played' }))!
  expect({ faction, points, legality, unit }).toEqual({ faction: { necrons: 1 }, points: undefined, legality: undefined, unit: undefined })
  expect((await viewCounts({ view: 'played', points: { in: ['2000-plus'], out: [] } }))?.faction).toBeUndefined()
})

it('reads again only the rosters saved since the last read, and counts each with its summary and owner as they are now', async () => {
  const [kept, saved, unshared, closed] = ['kept', 'saved', 'unshared', 'closed'].map((owner) => roster(owner, owner, 1990))
  publicRosters(kept!, saved!, unshared!, closed!)
  expect((await viewCounts({ view: 'public' }))?.points).toEqual({ '1500-1999': 4 })
  mocks.community.mockClear()
  publicRosters(kept!, { ...saved!, points: 900 }, closed!)
  mocks.versions.mockResolvedValue(
    [kept!, saved!, closed!].map(({ priceable }) => ({ id: priceable.id, version: priceable.id === 'saved-saved' ? '2' : '1' })),
  )
  // The kept one's summary was stored again meanwhile, as a corrected price is.
  mocks.kept.mockImplementation(async (lists: readonly { fingerprint: string }[]) => lists.map(() => ({ ...summary, points: 2010 })))
  mocks.owners.mockImplementation(
    async (ids: readonly string[]) => new Map(ids.filter((id) => id !== 'closed').map((id) => [id, { id, name: `renamed ${id}` }])),
  )
  vi.advanceTimersByTime(61_000)
  // The last finished read answers the first reader of a minute, while the next is made.
  await viewCounts({ view: 'public' })
  await vi.waitFor(async () => expect((await viewCounts({ view: 'public' }))?.points).toEqual({ 'under-1000': 1, '2000-plus': 1 }))
  expect(mocks.community.mock.calls).toEqual([[['saved-saved']]])
  const { discoverRowsFor } = await import('./discoverIndex')
  const { rows } = await discoverRowsFor(null, new Map())
  expect(rows.filter((row) => row.source === 'community' && row.matches('renamed kept'))).toHaveLength(1)
})

it("reads a battle's army's summary again only once it was stored again, its battle changed or it was deleted", async () => {
  const points = async () => {
    vi.advanceTimersByTime(61_000)
    return (await counts())!.points
  }
  expect(await points()).toEqual({ '1500-1999': 1 })
  expect(await points()).toEqual({ '1500-1999': 1 })
  expect(mocks.stored).toHaveBeenCalledTimes(1)
  mocks.stored.mockResolvedValue([{ ...summary, points: 900 }])
  mocks.summaryVersions.mockImplementation(async (lookups: readonly { key: string }[]) => lookups.map(({ key }) => ({ key, version: '2' })))
  expect(await points()).toEqual({ 'under-1000': 1 })
  mocks.stored.mockResolvedValue([undefined])
  mocks.pages.mockImplementation(async function* () {
    yield { armies: [{ seated: ['alice', 'bob'], army: { ...army, revision: 2 } }] }
  })
  expect(await points()).toEqual({})
  mocks.summaryVersions.mockResolvedValue([])
  expect(await points()).toEqual({})
  expect(mocks.stored).toHaveBeenCalledTimes(3)
})

it('reads every roster and battle summary again once the prices they were stored under move', async () => {
  publicRosters(roster('friend', 'Full', 1990))
  mocks.kept.mockImplementation(async (lists: readonly unknown[]) => lists.map(() => summary))
  const read = async () => {
    vi.advanceTimersByTime(61_000)
    await viewCounts({ view: 'public' })
    await counts()
    return { rosters: mocks.community.mock.calls.length, battles: mocks.stored.mock.calls.length }
  }
  expect(await read()).toEqual({ rosters: 1, battles: 1 })
  expect(await read()).toEqual({ rosters: 1, battles: 1 })
  mocks.under.mockReturnValue('new prices')
  await read()
  // The reader is answered from the last finished read while the next one runs.
  await vi.waitFor(() =>
    expect({ rosters: mocks.community.mock.calls.length, battles: mocks.stored.mock.calls.length }).toEqual({ rosters: 2, battles: 2 }),
  )
})
