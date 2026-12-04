import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { discoverCountsSchema } from '../core/discoverCounts'

const mocks = vi.hoisted(() => ({ newest: vi.fn(), priced: vi.fn(), community: vi.fn() }))
vi.mock('./app', () => ({
  app: () => ({
    factionIndexFor: async () => ({ factions: [] }),
    battleFactionsFor: async () => [],
    service: {
      rosterService: { discoverRosters: mocks.community },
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

/** The module as one test reads it, resolved before any request starts. */
async function load() {
  const { discoverCountsFor } = await import('./discoverIndex')
  const { HeldRead } = await import('./heldRead')
  return {
    counts: (reading = {}) => discoverCountsFor(discoverCountsSchema.parse({}), null, reading),
    held: vi.spyOn(HeldRead.prototype, 'read'),
  }
}

async function counts(reading = {}) {
  return (await load()).counts(reading)
}

beforeEach(() => {
  vi.resetModules()
  vi.useFakeTimers({ now: 1_000_000 })
  mocks.newest.mockReset().mockResolvedValue({ armies: [{ seated: ['alice', 'bob'], army }], partial: false })
  mocks.priced.mockReset().mockResolvedValue([summary])
  mocks.community.mockReset().mockResolvedValue({ rosters: [], nextCursor: null })
})
afterEach(() => vi.useRealTimers())

it('serves no Played counts from an earlier read once its hold is over and the refresh fails', async () => {
  expect(played(await counts())).toBe(1)
  vi.advanceTimersByTime(61_000)
  mocks.priced.mockRejectedValueOnce(new Error('battle logs unavailable'))
  await expect(counts()).rejects.toThrow('battle logs unavailable')
})

it('refreshes once for a reader who joined a warm-up read that left a Played army unpriced', async () => {
  const { counts: read, held } = await load()
  let finish!: (value: unknown) => void
  mocks.priced.mockReturnValueOnce(new Promise((resolve) => (finish = resolve)))
  const warm = read({ warm: true })
  await vi.waitFor(() => expect(mocks.priced).toHaveBeenCalledOnce())
  const reader = read()
  // The reader has joined the warm-up's read before it settles.
  await vi.waitFor(() => expect(held).toHaveBeenCalledTimes(2))
  finish([null])
  expect([played(await warm), played(await reader)]).toEqual([0, 1])
})

it('counts no Played army when the response leaves after the Played read’s minute, though that read settled within it', async () => {
  const { counts: read } = await load()
  let finish!: (value: unknown) => void
  mocks.community.mockReturnValueOnce(new Promise((resolve) => (finish = resolve)))
  const answer = read()
  await vi.waitFor(() => expect(mocks.priced).toHaveBeenCalledOnce())
  vi.advanceTimersByTime(61_000)
  finish({ rosters: [], nextCursor: null })
  const counted = await answer
  expect({ played: played(counted), partial: (counted as { partial?: boolean } | null)?.partial }).toEqual({ played: 0, partial: true })
})

it('reads again for a reader when a warm-up read left a Played army unpriced', async () => {
  mocks.priced.mockResolvedValueOnce([null])
  expect(played(await counts({ warm: true }))).toBe(0)
  expect(played(await counts())).toBe(1)
})
