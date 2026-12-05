import { beforeEach, expect, it, vi } from 'vitest'
import { reviewRosterSetup, verifySetupReview } from './rosterSetupReview'
import { priceSchema, saveRosterSchema } from '../../../contracts/schemas'
import { requireReviewedRoster } from '../../offline/reviewedRoster'

const mocks = vi.hoisted(() => ({ price: vi.fn(), load: vi.fn(), owner: 'alice' as string | null, serverOnly: false }))
vi.mock('../../functions', () => ({ priceRoster: mocks.price, sharedRoster: mocks.load }))
vi.mock('../../offline/localRuntime', () => ({
  localOwner: () => (mocks.owner ? { id: mocks.owner } : null),
  localEngine: () => (mocks.serverOnly ? null : {}),
}))
const source = saveRosterSchema.parse({
  id: 'army',
  name: 'Army',
  catalogueId: 'cat',
  detachmentIds: ['first', 'second'],
  disposition: 'disposition',
  limit: 2000,
  picks: [
    { entryId: 'captain', choices: { weapon: 'sword', relic: 'relic' } },
    { entryId: 'ally', catalogueId: 'allies', attachedTo: 0 },
  ],
  prep: null,
})
const setup = {
  name: source.name,
  catalogueId: source.catalogueId,
  detachmentIds: ['first'],
  disposition: null,
  limit: 1000,
  pointsBudget: null,
  waivedRules: [],
  optionalRules: [],
  borrowedDetachmentId: null,
  visibility: 'private' as const,
}
const priced = {
  revision: 'rules-a',
  points: 1200,
  units: [
    { key: 0, choices: [{ key: 'weapon' }, { key: 'relic', kind: 'enhancement' }] },
    { key: 1, choices: [] },
  ],
}
beforeEach(() => {
  vi.resetAllMocks()
  mocks.owner = 'alice'
  mocks.serverOnly = false
  mocks.price.mockResolvedValue(priced)
})

it('prices and keeps one immutable candidate with the authoritative removal transition', async () => {
  const reviewed = await reviewRosterSetup(source, setup)
  setup.detachmentIds.push('third')
  expect({
    original: source.picks[0]?.choices,
    candidate: reviewed.candidate,
    pricedInput: mocks.price.mock.calls[1]?.[0].data.units,
  }).toEqual({
    original: { weapon: 'sword', relic: 'relic' },
    candidate: {
      ...source,
      ...setup,
      detachmentIds: ['first'],
      picks: [{ entryId: 'captain', choices: { weapon: 'sword' } }, source.picks[1]],
    },
    pricedInput: [{ entryId: 'captain', choices: { weapon: 'sword' } }, source.picks[1]],
  })
  setup.detachmentIds.pop()
})

it('does not clear a different unit when source pricing omits an unavailable entry', async () => {
  mocks.price.mockResolvedValue({ ...priced, units: [{ key: 1, choices: [{ key: 'weapon', kind: 'enhancement' }] }] })
  expect((await reviewRosterSetup(source, setup)).candidate.picks[0]?.choices).toEqual(source.picks[0]?.choices)
})

it('refuses confirmation after a pricing revision changes', async () => {
  const reviewed = await reviewRosterSetup(source, setup)
  mocks.price.mockResolvedValue({ ...priced, revision: 'rules-b' })
  await expect(verifySetupReview(reviewed)).rejects.toThrow('rules or points changed')
})

it('refuses confirmation when the account switches during pricing', async () => {
  const reviewed = await reviewRosterSetup(source, setup)
  mocks.price.mockImplementation(async () => {
    mocks.owner = 'bob'
    return priced
  })
  await expect(verifySetupReview(reviewed)).rejects.toThrow('account changed')
})

it('retains the library roster that was loaded for review rather than loading a later copy at save', async () => {
  mocks.load.mockResolvedValue({ ...source, automaticName: false, prep: null })
  const reviewed = await reviewRosterSetup('army', setup)
  expect({ source: reviewed.source.picks, loads: mocks.load.mock.calls.length, candidate: reviewed.candidate.picks[0]?.choices }).toEqual({
    source: source.picks,
    loads: 1,
    candidate: { weapon: 'sword' },
  })
})

it('passes the save check of a library roster served a translation against its stored copy', async () => {
  const stored = { ...source, automaticName: false, picks: [{ entryId: 'squad', translatedVs: { models: { trooper: 5 }, options: {} } }] }
  mocks.load.mockResolvedValue(stored)
  mocks.price.mockResolvedValue({ ...priced, units: [{ key: 0, choices: [] }] })
  const reviewed = await reviewRosterSetup('army', setup)
  expect(() => requireReviewedRoster(stored, reviewed.source)).not.toThrow()
})

it("clears a removed Detachment's Enhancement from a VS pick's catalogue choices too", async () => {
  const vs = { models: { trooper: 5 }, options: {}, enhancement: 'vs-relic' }
  const stored = {
    ...source,
    automaticName: false,
    picks: [{ entryId: 'captain', choices: { weapon: 'sword', relic: 'relic' }, translatedVs: vs }],
  }
  mocks.load.mockResolvedValue(stored)
  mocks.price.mockImplementation(async ({ data }) => ({
    ...priced,
    units: [{ key: 0, choices: data.units[0].vs ? [{ key: 'vs-enhancement', kind: 'enhancement' }] : priced.units[0]!.choices }],
  }))
  const reviewed = await reviewRosterSetup('army', setup)
  expect(reviewed.candidate.picks).toEqual([
    { entryId: 'captain', choices: { weapon: 'sword' }, vs: { models: { trooper: 5 }, options: {} } },
  ])
})

it('captures one server version and stable receipt when durable local state is unavailable', async () => {
  mocks.serverOnly = true
  mocks.load.mockResolvedValue({ ...source, updatedAt: 7 })
  const reviewed = await reviewRosterSetup(source, setup)
  await verifySetupReview(reviewed)
  expect({
    version: reviewed.serverSave?.expectedVersion,
    receipt: reviewed.serverSave?.operationId,
    reads: mocks.load.mock.calls.length,
  }).toEqual({
    version: 7,
    receipt: expect.any(String),
    reads: 1,
  })
})

it('refuses to review a displayed server-only baseline that already changed', async () => {
  mocks.serverOnly = true
  mocks.load.mockResolvedValue({ ...source, name: 'Changed', updatedAt: 8 })
  await expect(reviewRosterSetup(source, setup)).rejects.toThrow('changed after your review')
})

it('lets the pricing entry point migrate folded review input once', async () => {
  const versions: string[] = []
  mocks.price.mockImplementation(async ({ data }) => {
    versions.push(priceSchema.parse(data).catalogueId)
    return priced
  })
  const folded = { ...source, catalogueId: 'current-rosters~2261-79a5-19d9-1668', detachmentIds: ['3caf-c168-c372-51b1'] }
  await reviewRosterSetup(folded, { ...setup, catalogueId: folded.catalogueId })
  expect(versions).toEqual(['2261-79a5-19d9-1668', '2261-79a5-19d9-1668'])
})
