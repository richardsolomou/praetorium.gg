import { beforeEach, describe, expect, it, vi } from 'vitest'
import { armySummariesFor, armySummariesJob, playedSummariesFor, storedPlayedSummaries } from './armySummaries'
import { playedFingerprint, priceRevision, pricingFingerprint } from './pricingFingerprint'
import { rosterAssessment } from './rosterStatus'

const reads = vi.hoisted(() => ({
  factionIndexFor: vi.fn(),
  loadsOnDemand: vi.fn(),
  pricesRevision: vi.fn(),
  everyPricesRevision: vi.fn(),
  repository: { armySummaries: vi.fn(), storeArmySummaries: vi.fn(), battleChangesRevision: vi.fn(), battleChanges: vi.fn() },
  battleFactionsFor: vi.fn(),
  service: {
    rosterService: { discoverRosters: vi.fn() },
    battleFeedService: { playedArmyPages: vi.fn(), playedArmyPicks: vi.fn(), playedArmiesIn: vi.fn() },
  },
}))
const prices = vi.hoisted(() => ({ heldRosterAssessments: vi.fn(), cachedRosterAssessmentsFor: vi.fn() }))
/** Whether fingerprints are taken as if `catalogue/edition-migrations.json` named no fold yet. */
const fold = vi.hoisted(() => ({ unknown: false }))

vi.mock('./app', () => ({ app: () => reads }))
vi.mock('./rosterPrices', () => prices)
vi.mock('../core/armySummaries', async (importOriginal) => {
  const original = await importOriginal<typeof import('../core/armySummaries')>()
  return { ...original, pricingCatalogueId: (id: string) => (fold.unknown ? id : original.pricingCatalogueId(id)) }
})

const OLD = 'old~book'
const CURRENT = 'mfm-1-6~1f19-6509-d906-ca10'
/** A retired preview that `catalogue/edition-migrations.json` folds into the current version's book. */
const FOLDED = 'custodes-11e~1f19-6509-d906-ca10'
const PREVIEW = 'preview~book'
const priced = { points: 1_000, problem: null, fielded: [] }
const stored = { points: 990, problem: 'over-limit' as const, fielded: [] }
const priceable = (catalogueId: string, limit = 2_000) => ({
  id: 'list',
  updatedAt: 2,
  catalogueId,
  detachmentIds: [],
  disposition: null,
  limit,
  picks: [],
  waivedRules: [],
  optionalRules: [],
  borrowedDetachmentId: null,
})
const pricing = (catalogueId: string, input = priceable(catalogueId), whole = true) => ({
  listing: { id: 'list', userId: 'owner', battleId: null, catalogueId },
  priceable: input,
  whole,
})
/** Every rules version's prices revision in these tests, unless one moves. */
const PRICES = 'prices'
/** What every rules version prices from together (`everyPricesRevision`). */
const EVERY = 'every'
/** A finished public battle's army as the feed's digest lists it, its log at `revision`. */
const digested = (catalogueId: string, revision = 3) => ({
  battle: 'token',
  battleId: 'battle',
  player: { id: 'owner' },
  revision,
  copied: { catalogueId },
  catalogueId,
  detachmentIds: [],
  disposition: null,
  limit: 2_000,
  pointsBudget: null,
  waivedRules: [],
  playedAt: 1,
})
/** What the army's battle log builds of it. */
const fielded = (army: ReturnType<typeof digested>) => ({ ...army, picks: [] })
const playedRow = (catalogueId: string, revision = 3, every = EVERY) => ({
  key: 'token:owner',
  userId: 'owner',
  battleId: 'battle',
  fingerprint: playedFingerprint({ revision, catalogueId }, priceRevision(PRICES, every))!,
  catalogueId,
  ...stored,
})
const storedRow = (catalogueId: string, fingerprint = pricingFingerprint(priceable(catalogueId), PRICES)) => ({
  key: 'list',
  userId: 'owner',
  battleId: null,
  fingerprint,
  catalogueId,
  ...stored,
})
const pricedLists = () => prices.cachedRosterAssessmentsFor.mock.calls.flatMap(([lists]) => lists as unknown[]).length
const stores = () => reads.repository.storeArmySummaries.mock.calls.length

beforeEach(() => {
  vi.clearAllMocks()
  reads.factionIndexFor.mockResolvedValue({
    factions: [
      { id: OLD, isDefault: false, edition: { id: 'old', status: 'retired' } },
      { id: CURRENT, isDefault: true, edition: { id: 'mfm-1-6', status: 'released' } },
      { id: PREVIEW, isDefault: false, edition: { id: 'preview', status: 'preview' } },
    ],
  })
  reads.pricesRevision.mockReturnValue(PRICES)
  reads.everyPricesRevision.mockReturnValue(EVERY)
  reads.repository.battleChangesRevision.mockResolvedValue(1)
  reads.repository.battleChanges.mockResolvedValue({ cursor: 1, battleIds: [] })
  reads.repository.armySummaries.mockResolvedValue([storedRow(OLD)])
  reads.repository.storeArmySummaries.mockResolvedValue(undefined)
  prices.heldRosterAssessments.mockImplementation(async (lists: unknown[]) => lists.map(() => undefined))
  // Every list prices at 1,000 points, judged by the real verdict against its own limit, budget and waivers.
  prices.cachedRosterAssessmentsFor.mockImplementation(async (lists: Parameters<typeof rosterAssessment>[0][]) =>
    lists.map((list) => rosterAssessment(list, { points: priced.points, detachmentError: null, errors: [], units: [] })),
  )
})

it('reads a list on an earlier rules version from its stored summary without pricing it', async () => {
  const summaries = await armySummariesFor([pricing(OLD)])
  expect({ summaries, priced: pricedLists() }).toEqual({ summaries: [stored], priced: 0 })
})

it('prices and stores a list on an earlier rules version whose input changed since its summary', async () => {
  await armySummariesFor([pricing(OLD, priceable(OLD, 1_000))])
  expect(reads.repository.storeArmySummaries).toHaveBeenCalledWith([
    { ...storedRow(OLD, pricingFingerprint(priceable(OLD, 1_000), PRICES)), ...priced },
  ])
})

it('prices a list on an earlier rules version whose prices revision moved since its summary was stored', async () => {
  reads.pricesRevision.mockReturnValue('corrected')
  expect(await armySummariesFor([pricing(OLD)])).toEqual([priced])
})

it('prices in a warm-up no list whose rules version loads on demand and has nothing stored', async () => {
  reads.repository.armySummaries.mockResolvedValue([])
  reads.loadsOnDemand.mockImplementation((catalogueId: string) => catalogueId !== CURRENT)
  const summaries = await armySummariesFor([pricing(OLD), pricing(PREVIEW), pricing(CURRENT)], { warm: true })
  expect({ summaries, priced: pricedLists() }).toEqual({ summaries: [null, null, priced], priced: 1 })
})

it('prices a list on the current rules version whatever is stored', async () => {
  expect(await armySummariesFor([pricing(CURRENT)])).toEqual([priced])
})

it('prices a list on a version folded into the current one and never stores it', async () => {
  reads.repository.armySummaries.mockResolvedValue([storedRow(FOLDED)])
  const summaries = await armySummariesFor([pricing(FOLDED)])
  expect({ summaries, stored: stores() }).toEqual({ summaries: [priced], stored: 0 })
})

it('prices a list on a preview and never stores it, whatever is stored for its input', async () => {
  reads.repository.armySummaries.mockResolvedValue([storedRow(PREVIEW)])
  const summaries = await armySummariesFor([pricing(PREVIEW)])
  expect({ summaries, stored: stores() }).toEqual({ summaries: [priced], stored: 0 })
})

it('prices an army whose log moved past its digest on the log’s budget, without the cache, and never stores it', async () => {
  reads.repository.armySummaries.mockResolvedValue([playedRow(OLD)])
  reads.service.battleFeedService.playedArmyPicks.mockResolvedValue([{ ...fielded(digested(OLD)), pointsBudget: 900, revision: 4 }])
  const summaries = await playedSummariesFor([digested(OLD)] as never, null)
  expect({ summaries, cache: prices.cachedRosterAssessmentsFor.mock.calls.at(-1)?.[1], stored: stores() }).toEqual({
    summaries: [{ ...priced, problem: 'over-limit' }],
    cache: { cache: false },
    stored: 0,
  })
})

it('prices a list whose earlier version now folds into another earlier one rather than serve the row priced before the fold', async () => {
  reads.factionIndexFor.mockResolvedValue({
    factions: [
      { id: CURRENT, isDefault: false, edition: { id: 'mfm-1-6', status: 'retired' } },
      { id: 'next~book', isDefault: true, edition: { id: 'next', status: 'released' } },
    ],
  })
  fold.unknown = true
  const beforeTheFold = pricingFingerprint(priceable(FOLDED), PRICES)
  fold.unknown = false
  reads.repository.armySummaries.mockResolvedValue([storedRow(FOLDED, beforeTheFold)])
  expect(await armySummariesFor([pricing(FOLDED)])).toEqual([priced])
})

describe('a finished battle’s army', () => {
  beforeEach(() => {
    reads.service.battleFeedService.playedArmyPicks.mockImplementation(async (armies: ReturnType<typeof digested>[]) => armies.map(fielded))
  })

  it('reads its stored summary on the current rules version from its digest alone, reading no log', async () => {
    reads.repository.armySummaries.mockResolvedValue([playedRow(CURRENT)])
    const summaries = await storedPlayedSummaries([digested(CURRENT)] as never)
    expect({ summaries, logs: reads.service.battleFeedService.playedArmyPicks.mock.calls.length }).toEqual({ summaries: [stored], logs: 0 })
  })

  it('is priced again once its battle changes past the stored summary, leaving the row for the job to store', async () => {
    reads.repository.armySummaries.mockResolvedValue([playedRow(CURRENT, 2)])
    const summaries = await playedSummariesFor([digested(CURRENT)] as never, null)
    expect({ summaries, stored: stores() }).toEqual({ summaries: [priced], stored: 0 })
  })

  it('is priced again once any rules version’s prices move, though its own did not', async () => {
    reads.repository.armySummaries.mockResolvedValue([playedRow(CURRENT)])
    reads.everyPricesRevision.mockReturnValue('corrected elsewhere')
    expect(await playedSummariesFor([digested(CURRENT)] as never, null)).toEqual([priced])
  })
})

describe('the job storing summaries', () => {
  const onRevision = async (revision: string) => {
    const { factions } = await reads.factionIndexFor()
    reads.factionIndexFor.mockResolvedValue({ revision, factions })
  }

  beforeEach(() => {
    reads.service.rosterService.discoverRosters.mockResolvedValue({
      rosters: [{ priceable: priceable(OLD), owner: { id: 'owner' } }],
      nextCursor: null,
    })
    reads.service.battleFeedService.playedArmyPages.mockImplementation(async function* () {})
  })

  it('prices nothing on a second run while the faction index revision is unchanged', async () => {
    reads.repository.armySummaries.mockResolvedValue([])
    await onRevision('r1')
    const run = armySummariesJob()
    await run()
    prices.cachedRosterAssessmentsFor.mockClear()
    await run()
    expect(pricedLists()).toBe(0)
  })

  it('stores a changed battle’s armies though the roster pass fails', async () => {
    reads.service.rosterService.discoverRosters.mockRejectedValue(new Error('rosters unavailable'))
    reads.repository.armySummaries.mockResolvedValue([])
    reads.repository.battleChanges.mockResolvedValue({ cursor: 2, battleIds: ['battle'] })
    reads.service.battleFeedService.playedArmiesIn.mockResolvedValue([{ army: digested(CURRENT), fielded: fielded(digested(CURRENT)) }])
    await onRevision('r1')
    await armySummariesJob()()
    expect(reads.repository.storeArmySummaries.mock.calls.flatMap(([rows]) => rows as unknown[])).toEqual([
      { ...playedRow(CURRENT), ...priced },
    ])
  })

  it('stores the summaries missing once the faction index revision moves', async () => {
    await onRevision('r1')
    const run = armySummariesJob()
    await run()
    reads.repository.armySummaries.mockResolvedValue([])
    await onRevision('r2')
    await run()
    expect(reads.repository.storeArmySummaries).toHaveBeenCalledWith([{ ...storedRow(OLD), ...priced }])
  })

  it('stores again once an earlier version’s prices revision moves under the same faction index', async () => {
    await onRevision('r1')
    const run = armySummariesJob()
    await run()
    reads.pricesRevision.mockReturnValue('corrected')
    await run()
    expect(reads.repository.storeArmySummaries).toHaveBeenCalledWith([
      { ...storedRow(OLD, pricingFingerprint(priceable(OLD), 'corrected')), ...priced },
    ])
  })

  it('stores on the next run a list whose write failed, though its assessment is still held', async () => {
    reads.repository.armySummaries.mockResolvedValue([])
    reads.repository.storeArmySummaries.mockRejectedValueOnce(new Error('write failed'))
    await onRevision('r1')
    const run = armySummariesJob()
    await run().catch(() => {})
    prices.heldRosterAssessments.mockImplementation(async (lists: Parameters<typeof rosterAssessment>[0][]) =>
      lists.map((list) => rosterAssessment(list, { points: priced.points, detachmentError: null, errors: [], units: [] })),
    )
    await run()
    expect(stores()).toBe(2)
  })
})

describe('the job storing finished battles’ armies', () => {
  const pages = (...armies: ReturnType<typeof digested>[]) =>
    reads.service.battleFeedService.playedArmyPages.mockImplementation(async function* () {
      yield { armies: armies.map((army) => ({ seated: ['owner'], army })), more: false }
    })
  const logsRead = () => reads.service.battleFeedService.playedArmyPicks.mock.calls.flatMap(([armies]) => armies as unknown[]).length

  beforeEach(() => {
    reads.factionIndexFor.mockResolvedValue({ revision: 'r1', factions: [] })
    reads.service.rosterService.discoverRosters.mockResolvedValue({ rosters: [], nextCursor: null })
    reads.service.battleFeedService.playedArmyPicks.mockImplementation(async (armies: ReturnType<typeof digested>[]) => armies.map(fielded))
  })

  it('prices and stores an army on the current rules version with no stored summary, reading only its log', async () => {
    const matched = { ...digested(CURRENT), battle: 'kept' }
    pages(matched, digested(CURRENT))
    reads.repository.armySummaries.mockResolvedValue([{ ...playedRow(CURRENT), key: 'kept:owner' }])
    await armySummariesJob()()
    expect({ logs: logsRead(), stored: reads.repository.storeArmySummaries.mock.calls.flatMap(([rows]) => rows as unknown[]) }).toEqual({
      logs: 1,
      stored: [{ ...playedRow(CURRENT), ...priced }],
    })
  })

  it('stores the other armies when one cannot be priced, and moves on past its battle', async () => {
    pages()
    reads.repository.armySummaries.mockResolvedValue([])
    const run = armySummariesJob()
    await run()
    const broken = { ...digested(CURRENT), battle: 'broken', limit: 1_500 }
    const price = prices.cachedRosterAssessmentsFor.getMockImplementation()!
    prices.cachedRosterAssessmentsFor.mockImplementation(async (lists: { limit: number }[], ...rest: unknown[]) => {
      if (lists.some(({ limit }) => limit === broken.limit)) throw new Error('rules file unreadable')
      return price(lists, ...rest)
    })
    reads.repository.battleChanges.mockResolvedValueOnce({ cursor: 2, battleIds: ['battle', 'broken'] })
    reads.service.battleFeedService.playedArmiesIn.mockResolvedValue([
      { army: digested(CURRENT), fielded: fielded(digested(CURRENT)) },
      { army: broken, fielded: fielded(broken) },
    ])
    await run()
    await run()
    expect({
      stored: reads.repository.storeArmySummaries.mock.calls.flatMap(([rows]) => rows as unknown[]),
      after: reads.repository.battleChanges.mock.lastCall,
    }).toEqual({ stored: [{ ...playedRow(CURRENT), ...priced }], after: [2] })
  })

  it('walks every army again once an hour has passed, though nothing it keys on moved', async () => {
    pages()
    reads.repository.armySummaries.mockResolvedValue([])
    const now = vi.spyOn(Date, 'now').mockReturnValue(1_000_000)
    const run = armySummariesJob()
    await run()
    await run()
    now.mockReturnValue(1_000_000 + 60 * 60_000)
    await run()
    now.mockRestore()
    expect(reads.service.battleFeedService.playedArmyPages).toHaveBeenCalledTimes(2)
  })

  it('stores the army of a battle that changed from its log, walking the other battles no more', async () => {
    pages()
    reads.repository.armySummaries.mockResolvedValue([])
    const run = armySummariesJob()
    await run()
    reads.repository.battleChanges.mockResolvedValue({ cursor: 2, battleIds: ['battle'] })
    reads.service.battleFeedService.playedArmiesIn.mockResolvedValue([{ army: digested(CURRENT), fielded: fielded(digested(CURRENT)) }])
    await run()
    expect({
      stored: reads.repository.storeArmySummaries.mock.calls.flatMap(([rows]) => rows as unknown[]),
      walks: reads.service.battleFeedService.playedArmyPages.mock.calls.length,
    }).toEqual({ stored: [{ ...playedRow(CURRENT), ...priced }], walks: 1 })
  })
})
