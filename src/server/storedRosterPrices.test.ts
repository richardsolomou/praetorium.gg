import { beforeEach, expect, it, vi } from 'vitest'
import { pricingCatalogueId } from '../core/armySummaries'
import { ASSESSMENT_VERSION, pricingFingerprint } from './pricingFingerprint'
import { refillRosterPrices, rosterPricesFor } from './storedRosterPrices'

const reads = vi.hoisted(() => ({
  pricesRevision: vi.fn(),
  everyPricesRevision: vi.fn(),
  loadsOnDemand: vi.fn(),
  factionIndexFor: vi.fn(),
  catalogue: vi.fn(),
  repository: { rosterPrices: vi.fn(), storeRosterPrices: vi.fn(), deleteOrphanRosterPrices: vi.fn(), unpricedRosters: vi.fn() },
}))
const prices = vi.hoisted(() => ({ cachedRosterAssessmentsFor: vi.fn() }))

vi.mock('./app', () => ({ app: () => reads }))
vi.mock('./rosterPrices', () => prices)

const BOOK = '5108-f98-63c2-53cb'
/** A rules version this server loads only when something reads it. */
const OLDER = 'older~book'
const roster = {
  id: 'list',
  userId: 'owner',
  updatedAt: 2,
  catalogueId: BOOK,
  detachmentIds: [],
  disposition: null,
  limit: 2_000,
  picks: [],
  waivedRules: [],
  optionalRules: [],
  borrowedDetachmentId: null,
}
const row = {
  rosterId: 'list',
  userId: 'owner',
  updatedAt: 2,
  catalogueId: pricingCatalogueId(BOOK),
  input: pricingFingerprint(roster, null),
  revision: `${ASSESSMENT_VERSION}:prices:every`,
  points: 1_990,
  problem: 'over-limit' as const,
}

beforeEach(() => {
  vi.clearAllMocks()
  reads.pricesRevision.mockReturnValue('prices')
  reads.everyPricesRevision.mockReturnValue('every')
  reads.loadsOnDemand.mockImplementation((catalogueId: string) => catalogueId.includes('older'))
  reads.factionIndexFor.mockResolvedValue({ factions: [{ id: BOOK }, { id: OLDER }] })
  reads.catalogue.mockReturnValue(null)
  reads.repository.deleteOrphanRosterPrices.mockResolvedValue(0)
  reads.repository.storeRosterPrices.mockResolvedValue(undefined)
  prices.cachedRosterAssessmentsFor.mockImplementation(async (lists: unknown[]) =>
    lists.map(() => ({ points: 2_000, verdict: { problem: null }, fielded: [] })),
  )
})

it('reads a stored price that answers for the roster instead of pricing it', async () => {
  reads.repository.rosterPrices.mockResolvedValue([row])
  expect(await rosterPricesFor([roster], 'owner')).toEqual([{ points: 1_990, problem: 'over-limit' }])
})

it.each([
  ['another version', { updatedAt: 1 }],
  // As keeping a list's translations leaves it: the same version, other picks.
  ['other picks at the same version', { input: pricingFingerprint({ ...roster, picks: [{ entryId: 'translated' }] }, null) }],
  ['moved prices', { revision: `${ASSESSMENT_VERSION}:older-prices` }],
  ['another catalogue', { catalogueId: 'other-book' }],
  ['another owner', { userId: 'someone-else' }],
])('never shows a stored price for %s, and prices the roster instead', async (_case, change) => {
  reads.repository.rosterPrices.mockResolvedValue([{ ...row, ...change }])
  expect(await rosterPricesFor([roster], 'owner')).toEqual([expect.objectContaining({ points: 2_000, problem: null })])
})

it('never shows a stored price once an earlier rules version a pick can price in moves its prices', async () => {
  reads.repository.rosterPrices.mockResolvedValue([row])
  reads.everyPricesRevision.mockReturnValue('corrected')
  expect(await rosterPricesFor([roster], 'owner')).toEqual([expect.objectContaining({ points: 2_000, problem: null })])
})

it('never loads a rules version to backfill: a roster on one that loads on demand is left for its first reader', async () => {
  const stored = (id: string, catalogueId: string) => ({
    ...roster,
    id,
    name: id,
    automaticName: false,
    detachmentId: null,
    pointsBudget: null,
    picks: '[]',
    prep: null,
    tags: '[]',
    waivedRules: '[]',
    optionalRules: '[]',
    baseRosterId: null,
    copiedFromRosterId: null,
    printedDefaults: true,
    locked: false,
    archived: false,
    sharingDeclined: false,
    visibility: 'public' as const,
    source: 'editable' as const,
    createdAt: 1,
    catalogueId,
  })
  reads.repository.unpricedRosters
    .mockResolvedValueOnce({ rows: [stored('current', BOOK), stored('older', OLDER)], next: null })
    .mockResolvedValueOnce({ rows: [], next: null })
  await refillRosterPrices()
  const written = reads.repository.storeRosterPrices.mock.calls.flatMap(([rows]) => rows as { rosterId: string }[])
  expect(written.map(({ rosterId }) => rosterId)).toEqual(['current'])
})
