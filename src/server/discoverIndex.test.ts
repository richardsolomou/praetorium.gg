import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { discoverCountsSchema } from '../core/discoverCounts'

const mocks = vi.hoisted(() => ({ newest: vi.fn(), priced: vi.fn() }))
vi.mock('./app', () => ({
  app: () => ({
    factionIndexFor: async () => ({ factions: [] }),
    battleFactionsFor: async () => [],
    service: {
      rosterService: { discoverRosters: async () => ({ rosters: [], nextCursor: null }) },
      battleFeedService: { newestPlayedArmies: mocks.newest },
    },
    winningLists: { lists: () => ({ lists: [] }) },
  }),
}))
vi.mock('./armySummaries', () => ({ armySummariesFor: async () => [], playedSummariesFor: mocks.priced }))

const army = {
  catalogueId: 'necrons',
  copied: { catalogueId: 'necrons', familyId: 'necrons', detachmentIds: [] },
  limit: 2000,
  disposition: null,
  outcome: { result: 'won' },
  against: [],
  playedAt: 1,
}
const summary = { points: 2000, problem: null, fielded: [] }
const played = (answer: unknown) => (answer as { source?: Record<string, number> } | null)?.source?.played ?? 0

async function counts(reading = {}) {
  const { discoverCountsFor } = await import('./discoverIndex')
  return discoverCountsFor(discoverCountsSchema.parse({}), null, reading)
}

beforeEach(() => {
  vi.resetModules()
  vi.useFakeTimers({ now: 1_000_000 })
  mocks.newest.mockReset().mockResolvedValue({ armies: [{ seated: ['alice', 'bob'], army }], partial: false })
  mocks.priced.mockReset().mockResolvedValue([summary])
})
afterEach(() => vi.useRealTimers())

it('serves no Played counts from an earlier read once its hold is over and the refresh fails', async () => {
  expect(played(await counts())).toBe(1)
  vi.advanceTimersByTime(61_000)
  mocks.priced.mockRejectedValueOnce(new Error('battle logs unavailable'))
  await expect(counts()).rejects.toThrow('battle logs unavailable')
})

it('keeps one priced read of the newest battles in flight past its hold', async () => {
  let finish!: (value: unknown) => void
  mocks.priced.mockReturnValueOnce(new Promise((resolve) => (finish = resolve)))
  const first = counts()
  await vi.waitFor(() => expect(mocks.priced).toHaveBeenCalledOnce())
  vi.advanceTimersByTime(61_000)
  const second = counts()
  finish([summary])
  expect([played(await first), played(await second), mocks.newest.mock.calls.length]).toEqual([1, 1, 1])
})

it('reads again for a reader when a warm-up read left a Played army unpriced', async () => {
  mocks.priced.mockResolvedValueOnce([null])
  expect(played(await counts({ warm: true }))).toBe(0)
  expect(played(await counts())).toBe(1)
})
