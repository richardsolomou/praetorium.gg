import { beforeEach, describe, expect, it, vi } from 'vitest'
import { armySummariesFor, armySummariesJob, currentSummariesRecheck, pickedSummariesFor, storedPlayedSummaries } from './armySummaries'
import { currentFingerprint, playedFingerprint, priceRevision, pricingFingerprint } from './pricingFingerprint'
import { rosterAssessment } from './rosterStatus'
import { discoveryPage, type RosterDiscoveryQuery } from '../core/rosterDiscovery'
import { editionFamilyId } from '../core/catalogueEdition'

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

vi.mock('./app', () => ({ app: () => reads }))
const timers = vi.hoisted(() => ({ wait: vi.fn(async (_ms: number) => undefined) }))
vi.mock('./rosterPrices', () => prices)
vi.mock('node:timers/promises', async (original) => ({
  ...(await original<typeof import('node:timers/promises')>()),
  setTimeout: timers.wait,
}))

const OLD = 'old~book'
const CURRENT = 'mfm-1-7~1f19-6509-d906-ca10'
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
      { id: CURRENT, isDefault: true, edition: { id: 'mfm-1-7', status: 'released' } },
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

describe('a list on the current rules version', () => {
  // This process remembers what it knows is stored, so each test takes a list of its own, told apart by its limit.
  const input = (limit: number) => priceable(CURRENT, limit)
  const row = (limit: number, revision = priceRevision(PRICES, EVERY)!) => storedRow(CURRENT, currentFingerprint(input(limit), revision)!)
  const read = (limit: number) => armySummariesFor([pricing(CURRENT, input(limit))])
  const lookups = () => reads.repository.armySummaries.mock.calls.length

  it('reads its stored summary without pricing it, and only once', async () => {
    reads.repository.armySummaries.mockResolvedValue([row(1_001)])
    const summaries = [await read(1_001), await read(1_001)]
    expect({ summaries, priced: pricedLists(), lookups: lookups() }).toEqual({ summaries: [[stored], [stored]], priced: 0, lookups: 1 })
  })

  it('reads its stored summary under its book’s plain ID too, though the index names only the version’s own', async () => {
    const plain = CURRENT.split('~')[1]!
    reads.repository.armySummaries.mockResolvedValue([
      storedRow(plain, currentFingerprint(priceable(plain), priceRevision(PRICES, EVERY))!),
    ])
    expect(await armySummariesFor([pricing(plain)])).toEqual([stored])
  })

  it('is priced and stored again once any rules version’s prices move', async () => {
    reads.repository.armySummaries.mockResolvedValue([row(1_002)])
    await read(1_002)
    reads.everyPricesRevision.mockReturnValue('moved')
    expect(await read(1_002)).toEqual([priced])
    expect(reads.repository.storeArmySummaries).toHaveBeenCalledExactlyOnceWith([
      { ...row(1_002, priceRevision(PRICES, 'moved')!), ...priced },
    ])
  })

  it('is priced and stored again once it is edited', async () => {
    reads.repository.armySummaries.mockResolvedValue([row(1_008)])
    await read(1_008)
    expect(await read(1_009)).toEqual([priced])
    expect(reads.repository.storeArmySummaries).toHaveBeenCalledExactlyOnceWith([{ ...row(1_009), ...priced }])
  })

  it('is priced again once its version is an earlier one, whose row an earlier version’s prices alone key', async () => {
    reads.repository.armySummaries.mockResolvedValue([row(1_003)])
    reads.factionIndexFor.mockResolvedValue({
      factions: [{ id: CURRENT, isDefault: false, edition: { id: 'mfm-1-7', status: 'released' } }],
    })
    expect(await read(1_003)).toEqual([priced])
  })

  it('is stored again by the next read when its write failed, and read no more once it is stored', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    reads.repository.armySummaries.mockResolvedValue([])
    reads.repository.storeArmySummaries.mockRejectedValueOnce(new Error('no database'))
    for (let time = 0; time < 3; time++) await read(1_004)
    expect({ stores: stores(), lookups: lookups() }).toEqual({ stores: 2, lookups: 2 })
  })

  it('waits for the write before it, so a read that prices every list takes one connection', async () => {
    reads.repository.armySummaries.mockResolvedValue([])
    const finish: (() => void)[] = []
    reads.repository.storeArmySummaries.mockImplementation(() => new Promise<void>((resolve) => finish.push(resolve)))
    await read(1_006)
    await read(1_007)
    const started = stores()
    finish[0]!()
    await vi.waitFor(() => expect(stores()).toBe(2))
    finish[1]!()
    expect(started).toBe(1)
  })

  it('is never stored without a prices revision', async () => {
    reads.pricesRevision.mockReturnValue(null)
    expect({ summaries: await read(1_005), stores: stores() }).toEqual({ summaries: [priced], stores: 0 })
  })
})

describe('the recheck of the current version’s stored summaries', () => {
  // Each stored row says 990 points under the key its list has now, and this release prices every list at 1,000.
  const input = (limit: number) => ({ ...priceable(CURRENT, limit), id: `list-${limit}` })
  const row = (limit: number) => ({
    ...storedRow(CURRENT, currentFingerprint(input(limit), priceRevision(PRICES, EVERY))!),
    key: `list-${limit}`,
  })
  const listing = (limit: number) => ({ id: `list-${limit}`, userId: 'owner', battleId: null, catalogueId: CURRENT })
  const read = (limit: number) => armySummariesFor([{ listing: listing(limit), priceable: input(limit), whole: true }])
  const publicLists = (...limits: number[]) =>
    reads.service.rosterService.discoverRosters.mockResolvedValue({
      rosters: limits.map((limit) => ({ priceable: input(limit), owner: { id: 'owner' } })),
      nextCursor: null,
    })
  const written = () => reads.repository.storeArmySummaries.mock.calls.flatMap(([rows]) => rows as unknown[])
  let warned: ReturnType<typeof vi.spyOn>

  beforeEach(() => {
    vi.spyOn(console, 'info').mockImplementation(() => {})
    warned = vi.spyOn(console, 'warn').mockImplementation(() => {})
  })

  it('corrects a row a pricing change left under an unchanged key, for readers of this process too, and reports how many', async () => {
    publicLists(2_001, 2_002, 2_003)
    const right = { ...row(2_002), ...priced }
    reads.repository.armySummaries.mockResolvedValue([row(2_001), right, { ...row(2_003), fingerprint: 'before an edit' }])
    const before = await read(2_001)
    await currentSummariesRecheck()(() => true, true)
    expect({ before, after: await read(2_001), written: written() }).toEqual({
      before: [stored],
      after: [priced],
      // The list edited since its row was stored is left to its next reader.
      written: [{ ...row(2_001), ...priced }],
    })
    expect(prices.cachedRosterAssessmentsFor.mock.calls.findLast(([lists]) => lists.length)).toEqual([
      [input(2_001), input(2_002)],
      { cache: false, background: true },
    ])
    expect(warned).toHaveBeenCalledExactlyOnceWith({ event: 'army_summaries_corrected', summaries: 1 })
  })

  it('leaves the summary stored for a list it cannot price at all', async () => {
    publicLists(2_009)
    reads.repository.armySummaries.mockResolvedValue([row(2_009)])
    prices.cachedRosterAssessmentsFor.mockImplementation(async (lists: Parameters<typeof rosterAssessment>[0][]) =>
      lists.map((list) => rosterAssessment(list, null)),
    )
    await currentSummariesRecheck()(() => true, true)
    expect(written()).toEqual([])
  })

  it('corrects what the server it replaced stored until it stopped, half a minute after this one was ready', async () => {
    publicLists(2_006)
    reads.repository.armySummaries.mockResolvedValue([{ ...row(2_006), ...priced }])
    timers.wait.mockImplementationOnce(async (ms) => {
      if (ms > 30_000) reads.repository.armySummaries.mockResolvedValue([row(2_006)])
    })
    await currentSummariesRecheck()(() => true, true)
    expect(written()).toEqual([{ ...row(2_006), ...priced }])
  })

  it('corrects the others in a book though one list fails to price, and tries that one again before it fails', async () => {
    publicLists(2_007, 2_008)
    reads.repository.armySummaries.mockResolvedValue([row(2_007), row(2_008)])
    const price = prices.cachedRosterAssessmentsFor.getMockImplementation()!
    let tries = 0
    prices.cachedRosterAssessmentsFor.mockImplementation(async (lists: { limit: number }[], ...rest: unknown[]) => {
      if (!lists.some(({ limit }) => limit === 2_007)) return price(lists, ...rest)
      if (lists.length === 1) tries += 1
      throw new Error('list unreadable')
    })
    await expect(currentSummariesRecheck()(() => true, true)).rejects.toThrow('list unreadable')
    expect({ tries, corrected: written()[0] }).toEqual({ tries: 4, corrected: { ...row(2_008), ...priced } })
  })

  it('runs again some minutes after a read or a write failed', async () => {
    publicLists(2_011)
    reads.repository.armySummaries.mockResolvedValue([row(2_011)])
    reads.repository.armySummaries.mockRejectedValueOnce(new Error('no database'))
    reads.repository.storeArmySummaries.mockRejectedValueOnce(new Error('no database'))
    await currentSummariesRecheck()(() => true, true)
    const corrected = written().at(-1)
    const waits = timers.wait.mock.calls.filter(([ms]) => ms >= 60_000).length
    // One wait before the first try, and one before each of the two that followed a failure.
    expect({ corrected, waits }).toEqual({ corrected: { ...row(2_011), ...priced }, waits: 3 })
  })

  it('prices only a sample of the lists while each summary it checks is right', async () => {
    const limits = Array.from({ length: 40 }, (_, index) => 4_000 + index)
    reads.service.rosterService.discoverRosters.mockImplementation(async ({ limit: count }: RosterDiscoveryQuery) => ({
      rosters: limits.slice(0, count).map((limit) => ({ priceable: input(limit), owner: { id: 'owner' } })),
      nextCursor: null,
    }))
    reads.repository.armySummaries.mockImplementation(async (lookups: { key: string }[]) =>
      limits.map((limit) => ({ ...row(limit), ...priced })).filter(({ key }) => lookups.some((lookup) => lookup.key === key)),
    )
    await currentSummariesRecheck()(() => true, true)
    expect({ priced: pricedLists(), written: written() }).toEqual({ priced: 10, written: [] })
  })

  it('reaches a wrong summary deep in a book, on a list saved under the bare ID of a book its rules version overrides', async () => {
    const bare = editionFamilyId(CURRENT)
    const day = 24 * 60 * 60_000
    const now = Date.now()
    const lists = Array.from({ length: 100 }, (_, index) => ({
      ...priceable(bare, 5_000 + index),
      id: `list-${index}`,
      userId: 'owner',
      name: 'list',
      visibility: 'public',
      createdAt: now - (index + 1) * day,
      updatedAt: now,
    }))
    reads.service.rosterService.discoverRosters.mockImplementation(async (query: RosterDiscoveryQuery) => {
      const { rows, nextCursor } = discoveryPage(lists, query)
      return { rosters: rows.map((list) => ({ priceable: list, owner: { id: 'owner' } })), nextCursor }
    })
    const rows = lists.map((list, index) => ({
      ...storedRow(bare, currentFingerprint(list, priceRevision(PRICES, EVERY))!),
      key: list.id,
      ...(index === 55 ? {} : priced),
    }))
    reads.repository.armySummaries.mockImplementation(async (lookups: { key: string }[]) =>
      rows.filter(({ key }) => lookups.some((lookup) => lookup.key === key)),
    )
    const random = vi.spyOn(Math, 'random').mockReturnValue(0.5)
    await currentSummariesRecheck()(() => true, true)
    random.mockRestore()
    expect(written()).toEqual([{ ...rows[55], ...priced }])
  })

  it('still reads a list that is edited while the walk is on an earlier page', async () => {
    const limits = Array.from({ length: 51 }, (_, index) => 3_000 + index)
    const lists = limits.map((limit) => ({
      ...input(limit),
      userId: 'owner',
      name: 'list',
      visibility: 'public',
      createdAt: 10_000 - limit,
      updatedAt: 10_000 - limit,
    }))
    reads.service.rosterService.discoverRosters.mockImplementation(async (query: RosterDiscoveryQuery) => {
      const { rows, nextCursor } = discoveryPage(lists, query)
      lists.at(-1)!.updatedAt = 20_000
      return { rosters: rows.map((list) => ({ priceable: input(list.limit), owner: { id: 'owner' } })), nextCursor }
    })
    reads.repository.armySummaries.mockImplementation(async (lookups: { key: string }[]) =>
      limits.map(row).filter(({ key }) => lookups.some((lookup) => lookup.key === key)),
    )
    await currentSummariesRecheck()(() => true, true)
    expect(written()).toHaveLength(limits.length)
  })

  it('corrects what this process holds when another server already corrected the row', async () => {
    publicLists(2_010)
    reads.repository.armySummaries.mockResolvedValue([row(2_010)])
    const before = await read(2_010)
    reads.repository.armySummaries.mockResolvedValue([{ ...row(2_010), ...priced }])
    await currentSummariesRecheck()(() => true, true)
    expect({ before, after: await read(2_010), written: written() }).toEqual({ before: [stored], after: [priced], written: [] })
    // One outdated here says others are, so every list is read, not the sample alone.
    expect(pricedLists()).toBe(2)
  })

  it('keeps a correction from a read that began before it', async () => {
    publicLists(2_004)
    let answer = (_rows: unknown[]) => {}
    reads.repository.armySummaries.mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)))
    const early = read(2_004)
    await vi.waitFor(() => expect(reads.repository.armySummaries).toHaveBeenCalledOnce())
    reads.repository.armySummaries.mockResolvedValue([row(2_004)])
    await currentSummariesRecheck()(() => true, true)
    answer([row(2_004)])
    await early
    expect(await read(2_004)).toEqual([priced])
  })

  it('writes nothing for a catalogue replaced as it priced, and runs whole for the one that replaced it, once', async () => {
    publicLists(2_005)
    reads.repository.armySummaries.mockResolvedValue([row(2_005)])
    const recheck = currentSummariesRecheck()
    await recheck(() => pricedLists() === 0, true)
    const replaced = written().length
    await recheck(() => true, true)
    await recheck(() => true, true)
    expect({ replaced, written: written().length, priced: pricedLists() }).toEqual({ replaced: 0, written: 1, priced: 3 })
  })

  it('leaves every summary alone on a catalogue whose build failed, and corrects them once a later build succeeds', async () => {
    publicLists(2_012)
    reads.repository.armySummaries.mockResolvedValue([row(2_012)])
    const recheck = currentSummariesRecheck()
    await recheck(() => true, false)
    const afterFailure = written()
    await recheck(() => true, true)
    expect({ afterFailure, later: written() }).toEqual({ afterFailure: [], later: [{ ...row(2_012), ...priced }] })
  })
})

it('prices a list on a preview and never stores it, whatever is stored for its input', async () => {
  reads.repository.armySummaries.mockResolvedValue([storedRow(PREVIEW)])
  const summaries = await armySummariesFor([pricing(PREVIEW)])
  expect({ summaries, stored: stores() }).toEqual({ summaries: [priced], stored: 0 })
})

it('prices an army whose log moved past its digest on the log’s budget, without the cache, and never stores it', async () => {
  reads.repository.armySummaries.mockResolvedValue([playedRow(OLD)])
  const summaries = await pickedSummariesFor([digested(OLD)] as never, [{ ...fielded(digested(OLD)), pointsBudget: 900, revision: 4 }])
  expect({ summaries, cache: prices.cachedRosterAssessmentsFor.mock.calls.at(-1)?.[1], stored: stores() }).toEqual({
    summaries: [{ ...priced, problem: 'over-limit' }],
    cache: { cache: false },
    stored: 0,
  })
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
    const summaries = await pickedSummariesFor([digested(CURRENT)] as never, [fielded(digested(CURRENT))])
    expect({ summaries, stored: stores() }).toEqual({ summaries: [priced], stored: 0 })
  })

  it('is priced again once any rules version’s prices move, though its own did not', async () => {
    reads.repository.armySummaries.mockResolvedValue([playedRow(CURRENT)])
    reads.everyPricesRevision.mockReturnValue('corrected elsewhere')
    expect(await pickedSummariesFor([digested(CURRENT)] as never, [fielded(digested(CURRENT))])).toEqual([priced])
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
      yield { armies: armies.map((army) => ({ seated: ['owner'], army })) }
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
