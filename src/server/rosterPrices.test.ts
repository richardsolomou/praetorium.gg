import fs from 'node:fs'
import path from 'node:path'
import { beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest'
import { bookOf } from './catalogue.fixtures'
import type { RosterPick } from '../core/roster'
import type { LoadedCatalogue } from '../shared/catalogueIndex'
import { calculateRosterPrice } from '../shared/pricing'
import { savedRosterPriceInput } from '../shared/rosterPriceInput'
import { SAVED_DATASHEET_UNAVAILABLE } from '../shared/retiredDatasheet'
import {
  cachedRosterAssessmentsFor,
  cachedRosterPrice,
  cachedRosterTotalsFor,
  cachedRosterVerdictsFor,
  cachedServedRosterPrice,
  heldRosterAssessments,
} from './rosterPrices'
import { armySummariesFor } from './armySummaries'
import { loadCatalogue, savedVersionSteps } from './catalogueIndex'
import { pricingFingerprint } from './pricingFingerprint'
import { gladiusList, intercessorSquad, VS_ONLY_RULES_VERSION, vsOnlySnapshot } from './vsOnly.fixtures'

const reads = vi.hoisted(() => ({
  factionIndexFor: vi.fn(),
  catalogueFor: vi.fn(),
  rulesFor: vi.fn(),
  pricesRevision: () => 'prices',
  everyPricesRevision: () => 'every',
  rulesVersionLoaded: () => true,
  repository: { armySummaries: vi.fn(), storeArmySummaries: vi.fn() },
}))

vi.mock('./app', () => ({ app: () => reads }))
/** How long pricing rested each time it gave way by a timer, which the test lets run out at once. */
const rested = vi.hoisted(() => [] as number[])
vi.mock('node:timers/promises', async (importOriginal) => ({
  ...(await importOriginal<typeof import('node:timers/promises')>()),
  setTimeout: async (ms: number) => void rested.push(ms),
}))
/** A clock pricing moves on, read through `performance.now` only while a test spies on it. */
const clock = vi.hoisted(() => ({ now: 0 }))
vi.mock('../shared/pricing', async (importOriginal) => {
  const original = await importOriginal<typeof import('../shared/pricing')>()
  return {
    ...original,
    calculateRosterAssessment: (...args: Parameters<typeof original.calculateRosterAssessment>) => {
      clock.now += 100
      return original.calculateRosterAssessment(...args)
    },
  }
})

const roster = (id: string) => ({
  id,
  updatedAt: 1,
  catalogueId: 'cat',
  detachmentIds: [],
  disposition: null,
  limit: 2_000,
  picks: [],
  waivedRules: ['warlord' as const],
})
const priceable = (id: string) => ({ ...roster(id), optionalRules: [], borrowedDetachmentId: null })

beforeEach(() => {
  vi.clearAllMocks()
  reads.factionIndexFor.mockResolvedValue({ revision: 'batch-test' })
  reads.catalogueFor.mockResolvedValue(bookOf({}))
  reads.rulesFor.mockResolvedValue({
    factionNames: new Map(),
    factionKeys: new Map(),
    detachmentReferences: new Map(),
    detachmentDetails: new Map(),
  })
})

it('loads one faction catalogue for several saved roster totals', async () => {
  const values = await cachedRosterTotalsFor([roster('batch-one'), roster('batch-two')])
  expect({ points: values.map((value) => value?.points), reads: reads.catalogueFor.mock.calls.length }).toEqual({
    points: [0, 0],
    reads: 1,
  })
})

it('keeps no assessment priced while a live catalogue refresh moved the revision its key names', async () => {
  // The refresh lands after the key is read and before pricing finishes.
  reads.factionIndexFor.mockResolvedValueOnce({ revision: 'before-refresh' }).mockResolvedValue({ revision: 'after-refresh' })
  await cachedRosterAssessmentsFor([priceable('refreshed')])
  reads.factionIndexFor.mockResolvedValue({ revision: 'before-refresh' })
  expect(await heldRosterAssessments([priceable('refreshed')])).toEqual([undefined])
})

it('reuses current totals without loading the faction again', async () => {
  await cachedRosterTotalsFor([roster('batch-repeat')])
  await cachedRosterTotalsFor([roster('batch-repeat')])
  expect(reads.catalogueFor).toHaveBeenCalledTimes(1)
})

it('returns the saved name with its totals', async () => {
  const [totals] = await cachedRosterTotalsFor([{ ...roster('stored-name'), name: 'My army' }])
  expect(totals?.label).toBe('My army')
})

it('retries totals when a faction read fails', async () => {
  reads.catalogueFor.mockRejectedValueOnce(new Error('faction unavailable'))
  await expect(cachedRosterTotalsFor([roster('batch-retry')])).rejects.toThrow('faction unavailable')
  await expect(cachedRosterTotalsFor([roster('batch-retry')])).resolves.toMatchObject([{ points: 0 }])
})

it('loads one faction catalogue for several saved roster verdicts', async () => {
  const values = await cachedRosterVerdictsFor([priceable('verdict-one'), priceable('verdict-two')])
  expect({ count: values.length, reads: reads.catalogueFor.mock.calls.length }).toEqual({ count: 2, reads: 1 })
})

it('reuses one full evaluation for library points and legality', async () => {
  reads.catalogueFor.mockResolvedValueOnce({
    ...bookOf({}),
    factions: [{ id: 'cat', name: 'Test catalogue', references: [] }],
  })
  const saved = priceable('page-assessment')
  const [assessment] = await cachedRosterAssessmentsFor([saved])
  expect(assessment).toMatchObject({ points: 0, verdict: { problem: null } })
  await cachedRosterVerdictsFor([saved])
  expect(reads.catalogueFor).toHaveBeenCalledTimes(1)
})

it('does not guess legality without rules', async () => {
  reads.rulesFor.mockResolvedValueOnce(null)
  await cachedRosterVerdictsFor([priceable('verdict-no-rules')])
  expect(reads.catalogueFor).not.toHaveBeenCalled()
})

it('starts a saved roster catalogue and rules read together', async () => {
  const started: string[] = []
  let release!: () => void
  const ready = new Promise<void>((resolve) => {
    release = resolve
  })
  reads.catalogueFor.mockImplementation(async () => {
    started.push('catalogue')
    await ready
    return bookOf({})
  })
  reads.rulesFor.mockImplementation(async () => {
    started.push('rules')
    await ready
    return null
  })
  const pricing = cachedRosterPrice(priceable('price-parallel'))
  try {
    await vi.waitFor(() => expect(started).toEqual(['catalogue', 'rules']))
  } finally {
    release()
  }
  await pricing
})

it('prices a list served a translation apart from its stored price, and any other list from its stored price', async () => {
  const translated: RosterPick = { entryId: 'retired-unit', translatedVs: { models: {}, options: {} } }
  await cachedRosterPrice(priceable('served-apart'))
  await cachedServedRosterPrice(priceable('served-apart'))
  expect(reads.catalogueFor).toHaveBeenCalledTimes(1)
  await cachedServedRosterPrice({ ...priceable('served-apart'), picks: [translated] })
  expect(reads.catalogueFor).toHaveBeenCalledTimes(2)
})

it('serves neither a stored summary nor a held assessment priced from other input at the same save', async () => {
  reads.factionIndexFor.mockResolvedValue({
    revision: 'fingerprint-test',
    factions: [{ id: 'old~cat', isDefault: false, edition: { id: 'old', status: 'retired' } }],
  })
  const before = { ...priceable('fingerprinted'), catalogueId: 'old~cat' }
  const after = { ...before, limit: 1_000 }
  reads.repository.armySummaries.mockResolvedValue([
    {
      key: before.id,
      userId: 'owner',
      battleId: null,
      fingerprint: pricingFingerprint(before, 'prices'),
      catalogueId: 'old~cat',
      points: 5,
      problem: null,
      fielded: [],
    },
  ])
  reads.repository.storeArmySummaries.mockResolvedValue(undefined)
  await cachedRosterAssessmentsFor([before])
  const [summary] = await armySummariesFor([
    { listing: { id: before.id, userId: 'owner', battleId: null, catalogueId: 'old~cat' }, priceable: after, whole: true },
  ])
  expect({ points: summary?.points, loads: reads.catalogueFor.mock.calls.length }).toEqual({ points: 0, loads: 2 })
})

it('lets other work in after a list that used up the slice, before pricing the next catalogue', async () => {
  const lists = [
    { ...priceable('turn-first'), catalogueId: 'first' },
    { ...priceable('turn-second'), catalogueId: 'second' },
  ]
  const now = vi.spyOn(performance, 'now').mockImplementation(() => clock.now)
  let between: Promise<unknown[]> | undefined
  setImmediate(() => {
    between = heldRosterAssessments(lists)
  })
  await cachedRosterAssessmentsFor(lists)
  now.mockRestore()
  expect((await between!).map(Boolean)).toEqual([true, false])
})

it('rests between slices only where no reader waits for the prices', async () => {
  const lists = (name: string) => ['first', 'second'].map((catalogueId) => ({ ...priceable(`${name}-${catalogueId}`), catalogueId }))
  const now = vi.spyOn(performance, 'now').mockImplementation(() => clock.now)
  onTestFinished(() => now.mockRestore())
  rested.length = 0
  await cachedRosterAssessmentsFor(lists('awaited'))
  expect(rested).toEqual([])
  await cachedRosterAssessmentsFor(lists('background'), { background: true })
  expect(rested.length).toBeGreaterThan(0)
  expect(Math.min(...rested)).toBeGreaterThan(0)
})

describe('a list holding a pick only an earlier rules version builds', () => {
  const { entryId, unit, sergeant, intercessor, wargearOption, grenadeLauncher } = intercessorSquad
  const kept: RosterPick = {
    entryId,
    vs: { models: { [sergeant]: 1, [intercessor]: 4 }, options: { [wargearOption]: { [`${unit}.earlier-launcher`]: 1 } } },
    rulesVersion: 'earlier-rules',
  }
  const saved = (id: string) => ({ ...priceable(id), ...gladiusList, detachmentIds: [...gladiusList.detachmentIds], picks: [kept] })
  let loaded: LoadedCatalogue

  beforeEach(() => {
    const directory = vsOnlySnapshot()
    onTestFinished(() => fs.rmSync(directory, { recursive: true, force: true }))
    const file = (rulesVersion: string) => path.join(directory, 'summaries', `${rulesVersion}.construction.json`)
    // The earlier version gave the squad a launcher the current one lacks, and charged 90 points for it.
    const earlier = fs.readFileSync(file(VS_ONLY_RULES_VERSION), 'utf8').replaceAll(grenadeLauncher, `${unit}.earlier-launcher`)
    fs.writeFileSync(file('earlier-rules'), earlier.replaceAll('"points":85', '"points":90'))
    loaded = loadCatalogue(directory)!
    reads.catalogueFor.mockResolvedValue(loaded)
  })

  it.each([
    ['a library price', async () => (await cachedRosterAssessmentsFor([saved('kept-assessment')]))[0]?.points],
    ['its totals', async () => (await cachedRosterTotalsFor([saved('kept-totals')]))[0]?.points],
    ['its page', async () => (await cachedRosterPrice(saved('kept-price')))?.points],
  ])('lets other requests in while it reads that version for %s', async (_, points) => {
    let answered = false
    setImmediate(() => (answered = true))
    expect(await points()).toBe(90)
    expect(answered).toBe(true)
  })

  it('prices the same for a read that comes while the version is half read', () => {
    const steps = savedVersionSteps(loaded, ['earlier-rules'])
    steps.next()
    steps.next()
    const price = calculateRosterPrice(savedRosterPriceInput(saved('kept-midway')), loaded, null)!
    expect(price.points).toBe(90)
    expect(price.errors.map(({ message }) => message)).not.toContain(SAVED_DATASHEET_UNAVAILABLE)
  })
})
