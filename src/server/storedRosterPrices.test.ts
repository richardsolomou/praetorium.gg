import { beforeEach, expect, it, vi } from 'vitest'
import { pricingCatalogueId } from '../core/armySummaries'
import { ASSESSMENT_VERSION, pricingFingerprint } from './pricingFingerprint'
import { refillRosterPrices, rosterPricesFor } from './storedRosterPrices'

const reads = vi.hoisted(() => ({
  pricesRevision: vi.fn(),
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
  revision: `${ASSESSMENT_VERSION}:prices`,
  points: 1_990,
  problem: 'over-limit' as const,
}
const priced = () => prices.cachedRosterAssessmentsFor.mock.calls.flatMap(([lists]) => lists as unknown[]).length

beforeEach(() => {
  vi.clearAllMocks()
  reads.pricesRevision.mockReturnValue('prices')
  reads.loadsOnDemand.mockImplementation((catalogueId: string) => catalogueId.includes('older'))
  reads.factionIndexFor.mockResolvedValue({ factions: [{ id: BOOK }, { id: OLDER }] })
  reads.catalogue.mockReturnValue(null)
  reads.repository.deleteOrphanRosterPrices.mockResolvedValue(0)
  reads.repository.storeRosterPrices.mockResolvedValue(undefined)
  prices.cachedRosterAssessmentsFor.mockImplementation(async (lists: unknown[]) =>
    lists.map(() => ({ points: 2_000, verdict: { problem: null }, fielded: [] })),
  )
})

it('reads a stored price that answers for the roster without pricing it', async () => {
  reads.repository.rosterPrices.mockResolvedValue([row])
  expect({ shown: await rosterPricesFor([roster], 'owner'), priced: priced() }).toEqual({
    shown: [{ points: 1_990, problem: 'over-limit' }],
    priced: 0,
  })
})

it.each([
  ['another version', { updatedAt: 1 }],
  ['other picks at the same version', { input: 'translated' }],
  ['moved prices', { revision: `${ASSESSMENT_VERSION}:older-prices` }],
  ['another catalogue', { catalogueId: 'other-book' }],
  ['another owner', { userId: 'someone-else' }],
])('never shows a stored price for %s, and prices the roster instead', async (_case, change) => {
  reads.repository.rosterPrices.mockResolvedValue([{ ...row, ...change }])
  expect({ shown: await rosterPricesFor([roster], 'owner'), priced: priced() }).toEqual({
    shown: [expect.objectContaining({ points: 2_000, problem: null })],
    priced: 1,
  })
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
  expect({ priced: priced(), written: written.map(({ rosterId }) => rosterId) }).toEqual({ priced: 1, written: ['current'] })
})
