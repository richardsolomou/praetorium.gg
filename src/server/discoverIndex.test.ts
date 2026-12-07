import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { discoverCountsSchema } from '../core/discoverCounts'

const mocks = vi.hoisted(() => ({ pages: vi.fn(), stored: vi.fn(), community: vi.fn() }))
vi.mock('./app', () => ({
  app: () => ({
    factionIndexFor: async () => ({ factions: [] }),
    battleFactionsFor: async () => [],
    service: {
      rosterService: { discoverRosters: mocks.community },
      battleFeedService: { playedArmyPages: mocks.pages },
    },
    winningLists: { lists: () => ({ lists: [] }) },
  }),
}))
vi.mock('./armySummaries', () => ({ armySummariesFor: async () => [], storedPlayedSummaries: mocks.stored }))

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
  mocks.community.mockReset().mockResolvedValue({ rosters: [], nextCursor: null })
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
  mocks.community.mockReturnValueOnce(new Promise((resolve) => (finish = resolve)))
  const answer = read()
  await vi.waitFor(() => expect(mocks.stored).toHaveBeenCalledOnce())
  vi.advanceTimersByTime(61_000)
  finish({ rosters: [], nextCursor: null })
  expect(await answer).toBeNull()
})
