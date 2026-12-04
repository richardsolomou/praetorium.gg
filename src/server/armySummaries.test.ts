import { beforeEach, expect, it, vi } from 'vitest'
import { armySummariesFor } from './armySummaries'

const reads = vi.hoisted(() => ({
  factionIndexFor: vi.fn(),
  repository: { armySummaries: vi.fn(), storeArmySummaries: vi.fn() },
}))
const prices = vi.hoisted(() => ({ heldRosterAssessments: vi.fn(), cachedRosterAssessmentsFor: vi.fn() }))

vi.mock('./app', () => ({ app: () => reads }))
vi.mock('./rosterPrices', () => prices)

const priced = { points: 1_000, problem: null, fielded: [] }
const stored = { points: 990, problem: 'over-limit' as const, fielded: [] }
const list = (catalogueId: string, updatedAt = 2) => ({ id: 'list', userId: 'owner', updatedAt, catalogueId })
const priceable = vi.fn(async (lists: unknown[]) => lists as never[])

beforeEach(() => {
  vi.clearAllMocks()
  reads.factionIndexFor.mockResolvedValue({
    factions: [
      { id: 'old~book', isDefault: false, edition: { id: 'old' } },
      { id: 'new~book', isDefault: true, edition: { id: 'new' } },
    ],
  })
  reads.repository.armySummaries.mockResolvedValue([{ key: 'list', userId: 'owner', updatedAt: 2, ...stored }])
  reads.repository.storeArmySummaries.mockResolvedValue(undefined)
  prices.heldRosterAssessments.mockImplementation(async (lists: unknown[]) => lists.map(() => undefined))
  prices.cachedRosterAssessmentsFor.mockImplementation(async (lists: unknown[]) =>
    lists.map(() => ({ points: priced.points, verdict: { problem: null }, fielded: [] })),
  )
})

it('reads a list on an earlier rules version from its stored summary without pricing it', async () => {
  const summaries = await armySummariesFor([list('old~book')], priceable)
  expect({ summaries, priced: priceable.mock.calls.length }).toEqual({ summaries: [stored], priced: 0 })
})

it('prices and stores a list on an earlier rules version saved since its summary', async () => {
  await armySummariesFor([list('old~book', 3)], priceable)
  expect(reads.repository.storeArmySummaries).toHaveBeenCalledWith([{ key: 'list', userId: 'owner', updatedAt: 3, ...priced }])
})

it('prices a list on the current rules version whatever is stored', async () => {
  expect(await armySummariesFor([list('new~book')], priceable)).toEqual([priced])
})
