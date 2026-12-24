import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { discoverCountsSchema, rosterViewCountsSchema } from '../core/discoverCounts'

const mocks = vi.hoisted(() => ({
  pages: vi.fn(),
  stored: vi.fn(),
  ids: vi.fn(),
  community: vi.fn(),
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
      rosterService: { discoverableRosterIds: mocks.ids, discoverableRosters: mocks.community, ownerIdsNamed: mocks.named },
      battleFeedService: { playedArmyPages: mocks.pages },
      socialService: { friendships: mocks.friends },
    },
    winningLists: { lists: () => ({ lists: [] }) },
  }),
}))
vi.mock('./armySummaries', () => ({ armySummariesFor: mocks.priced, storedPlayedSummaries: mocks.stored }))

const army = {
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
  mocks.ids.mockReset().mockResolvedValue([])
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
  mocks.stored.mockRejectedValueOnce(new Error('summaries unavailable'))
  await expect(counts()).rejects.toThrow('summaries unavailable')
})

it('answers no counts when the response leaves after the Played read’s minute, though that read settled within it', async () => {
  const { counts: read } = await load()
  let finish!: (value: unknown) => void
  mocks.ids.mockReturnValueOnce(new Promise((resolve) => (finish = resolve)))
  const answer = read()
  await vi.waitFor(() => expect(mocks.stored).toHaveBeenCalledOnce())
  vi.advanceTimersByTime(61_000)
  finish([])
  expect(await answer).toBeNull()
})

/** A public roster of `owner`'s, 1,000 points short of its 2,000-point limit unless it says otherwise. */
const roster = (owner: string, name = `${owner}'s list`, points = 1000) => ({
  owner: { id: owner, name: owner },
  summary: { name, catalogueId: 'necrons', detachmentIds: [], limit: 2000, disposition: null },
  priceable: { id: `${owner}-${name}`, catalogueId: 'necrons' },
  points,
})

function publicRosters(...rosters: ReturnType<typeof roster>[]) {
  mocks.ids.mockResolvedValue(rosters.map(({ priceable }) => priceable.id))
  mocks.community.mockImplementation(async (ids: readonly string[]) => rosters.filter(({ priceable }) => ids.includes(priceable.id)))
  mocks.priced.mockImplementation(async (lists: readonly { priceable: { id: string } }[]) =>
    lists.map(({ priceable }) => ({ ...summary, points: rosters.find((each) => each.priceable.id === priceable.id)!.points })),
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
