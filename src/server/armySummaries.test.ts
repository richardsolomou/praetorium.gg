import { beforeEach, expect, it, vi } from 'vitest'
import { armySummariesFor } from './armySummaries'

const reads = vi.hoisted(() => ({
  factionIndexFor: vi.fn(),
  repository: { armySummaries: vi.fn(), storeArmySummaries: vi.fn() },
}))
const prices = vi.hoisted(() => ({ heldRosterAssessments: vi.fn(), cachedRosterAssessmentsFor: vi.fn() }))

vi.mock('./app', () => ({ app: () => reads }))
vi.mock('./rosterPrices', () => prices)

const OLD = 'old~book'
const CURRENT = 'mfm-1-6~1f19-6509-d906-ca10'
/** A retired preview that `catalogue/edition-migrations.json` folds into the current version's book. */
const FOLDED = 'custodes-11e~1f19-6509-d906-ca10'
const priced = { points: 1_000, problem: null, fielded: [] }
const stored = { points: 990, problem: 'over-limit' as const, fielded: [] }
const list = (catalogueId: string, updatedAt = 2) => ({ id: 'list', userId: 'owner', battleId: null, updatedAt, catalogueId })
const storedRow = (catalogueId: string) => ({ key: 'list', userId: 'owner', battleId: null, revision: 2, catalogueId, ...stored })
const pricedAs = (catalogueId?: string, updatedAt?: number) => async (lists: ReturnType<typeof list>[]) =>
  lists.map((listed) => ({
    ...listed,
    catalogueId: catalogueId ?? listed.catalogueId,
    updatedAt: updatedAt ?? listed.updatedAt,
  })) as never[]
const priceable = vi.fn(pricedAs())

beforeEach(() => {
  vi.clearAllMocks()
  reads.factionIndexFor.mockResolvedValue({
    factions: [
      { id: 'old~book', isDefault: false, edition: { id: 'old' } },
      { id: CURRENT, isDefault: true, edition: { id: 'mfm-1-6' } },
    ],
  })
  reads.repository.armySummaries.mockResolvedValue([storedRow(OLD)])
  reads.repository.storeArmySummaries.mockResolvedValue(undefined)
  prices.heldRosterAssessments.mockImplementation(async (lists: unknown[]) => lists.map(() => undefined))
  prices.cachedRosterAssessmentsFor.mockImplementation(async (lists: unknown[]) =>
    lists.map(() => ({ points: priced.points, verdict: { problem: null }, fielded: [] })),
  )
})

it('reads a list on an earlier rules version from its stored summary without pricing it', async () => {
  const summaries = await armySummariesFor([list(OLD)], priceable)
  expect({ summaries, priced: priceable.mock.calls.length }).toEqual({ summaries: [stored], priced: 0 })
})

it('prices and stores a list on an earlier rules version saved since its summary', async () => {
  await armySummariesFor([list(OLD, 3)], priceable)
  expect(reads.repository.storeArmySummaries).toHaveBeenCalledWith([{ ...storedRow(OLD), revision: 3, ...priced }])
})

it('prices a list on the current rules version whatever is stored', async () => {
  expect(await armySummariesFor([list(CURRENT)], priceable)).toEqual([priced])
})

it('prices a list on a version folded into the current one and never stores it', async () => {
  reads.repository.armySummaries.mockResolvedValue([storedRow(FOLDED)])
  const summaries = await armySummariesFor([list(FOLDED)], pricedAs(CURRENT))
  expect({ summaries, stored: reads.repository.storeArmySummaries.mock.calls.length }).toEqual({ summaries: [priced], stored: 0 })
})

it('neither serves nor stores a summary when the battle moved past the revision it was listed at', async () => {
  const summaries = await armySummariesFor([list(OLD, 3)], pricedAs(OLD, 4))
  expect({ summaries, stored: reads.repository.storeArmySummaries.mock.calls.length }).toEqual({ summaries: [priced], stored: 0 })
})

it('prices a list whose earlier version now folds into another earlier one rather than serve the row priced before the fold', async () => {
  reads.factionIndexFor.mockResolvedValue({
    factions: [
      { id: CURRENT, isDefault: false, edition: { id: 'mfm-1-6' } },
      { id: 'next~book', isDefault: true, edition: { id: 'next' } },
    ],
  })
  reads.repository.armySummaries.mockResolvedValue([storedRow(FOLDED)])
  expect(await armySummariesFor([list(FOLDED)], pricedAs(CURRENT))).toEqual([priced])
})
