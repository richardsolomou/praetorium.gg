import { beforeEach, describe, expect, it, vi } from 'vitest'
import { reviewRosterSetup, verifySetupReview } from './rosterSetupReview'
import { priceSchema, saveRosterSchema } from '../../../contracts/schemas'
import { requireReviewedRoster } from '../../offline/reviewedRoster'
import { calculateRosterPrice } from '../../../shared/pricing'
import { rosterPricedProperties } from '../../../shared/rosterTelemetry'
import { vsRosterData } from '../../../shared/vsDataLegality'
import type { LoadedCatalogue } from '../../../shared/catalogueIndex'
import { bookOf, categories, enhancement } from '../../../server/catalogue.fixtures'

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

describe('a removed Detachment, priced as the server prices it', () => {
  // A catalogue Captain whose Enhancements group offers a relic only under the second Detachment, which VS Data also
  // fields, and a squad only VS Data defines, so no catalogue datasheet stands for it.
  const record = (name: string, data: Record<string, unknown>) => ({ name, data: { formatVersion: 2, ...data } })
  const vsRoster = vsRosterData(
    {
      release: 'test',
      rulesVersion: { edition: '11th', update: 'test' },
      unavailable: [],
      points: [],
      definitions: {
        faction: { host: record('Host', {}) },
        enhancement: {
          'host.second.vs-relic': record('Relic', {
            detachment: 'host.second',
            type: 'model',
            eligibility: { anyOf: [{ keywords: ['CHARACTER'] }] },
          }),
        },
        unit: {
          'host.captain': record('Captain', { faction: 'host', keywords: ['CHARACTER', 'INFANTRY'], sizes: [1] }),
          'host.squad': record('Squad', { faction: 'host', keywords: ['INFANTRY'], sizes: [5] }),
        },
        model: {
          'host.captain.model': record('Captain', { unit: 'host.captain', min: 1, max: 1, wargear: {} }),
          'host.squad.model': record('Trooper', { unit: 'host.squad', min: 5, max: 5, wargear: {} }),
        },
      },
    },
    { books: { cat: 'host' }, detachments: { second: 'host.second' }, units: { captain: 'host.captain' }, enhancements: {} },
    null,
    (id) => (id === 'captain' ? 'Captain' : undefined),
  )
  const one = (id: string) => [
    { id: `${id}-min`, type: 'min' as const, value: 1, field: 'selections', scope: 'parent' },
    { id: `${id}-max`, type: 'max' as const, value: 1, field: 'selections', scope: 'parent' },
  ]
  const book = bookOf({
    selectionEntries: [
      {
        id: 'detachment',
        name: 'Detachment',
        type: 'upgrade',
        selectionEntryGroups: [
          {
            id: 'detachments',
            name: 'Detachment',
            selectionEntries: [
              { id: 'first', name: 'First Host', type: 'upgrade' },
              { id: 'second', name: 'Second Host', type: 'upgrade' },
            ],
          },
        ],
      },
      {
        id: 'captain',
        name: 'Captain',
        type: 'model',
        categoryLinks: categories('Character'),
        selectionEntryGroups: [
          {
            id: 'weapon',
            name: 'Weapon',
            defaultSelectionEntryId: 'sword',
            constraints: one('weapon'),
            selectionEntries: [
              { id: 'sword', name: 'Sword', type: 'upgrade' },
              { id: 'axe', name: 'Axe', type: 'upgrade' },
            ],
          },
          {
            id: 'enhancements',
            name: 'Enhancements',
            constraints: [{ id: 'enhancements-max', type: 'max', value: 1, field: 'selections', scope: 'parent' }],
            selectionEntries: [
              {
                id: 'relic',
                name: 'Relic',
                type: 'upgrade',
                costs: enhancement(),
                modifiers: [
                  {
                    type: 'set',
                    field: 'hidden',
                    value: true,
                    conditions: [
                      {
                        type: 'lessThan',
                        value: 1,
                        field: 'selections',
                        scope: 'force',
                        childId: 'second',
                        shared: true,
                        includeChildSelections: true,
                      },
                    ],
                  },
                ],
              },
            ],
          },
        ],
      },
    ],
  })
  const loaded = {
    ...book,
    index: { ...book.index, attachments: vsRoster.attachments, attachmentHosts: vsRoster.attachmentHosts },
    vsRoster,
  } as unknown as LoadedCatalogue
  // The server function as it runs: each read is priced and sends `roster_priced`, here to a fake sink and unsampled.
  let sent: ReturnType<typeof rosterPricedProperties>[] = []
  beforeEach(() => {
    sent = []
    mocks.price.mockImplementation(async ({ data }) => {
      const input = priceSchema.parse(data)
      const price = calculateRosterPrice(input, loaded, null)
      sent.push(rosterPricedProperties(input, loaded, null, price))
      return price
    })
  })
  const captain = {
    entryId: 'captain',
    choices: { weapon: 'sword', enhancements: 'relic' },
    translatedVs: { models: { 'host.captain.model': 1 }, options: {}, enhancement: 'host.second.vs-relic' },
  }
  const squad = { models: { 'host.squad.model': 5 }, options: {} }
  const squads = [
    { entryId: 'vs:host.squad', vs: squad },
    // An explicit empty selection is no catalogue choice, so it's no reason to read the pick without its VS pick.
    { entryId: 'vs:host.squad', choices: { 'old-slot': '' }, vs: squad },
  ]
  const review = async (picks: object[]) => {
    sent = []
    mocks.load.mockResolvedValue({ ...source, automaticName: false, picks })
    const reviewed = await reviewRosterSetup('army', setup)
    return { picks: reviewed.candidate.picks, errors: sent.map((event) => event.error_count) }
  }

  it("clears the Enhancement the catalogue reading names from a VS pick's choices, and keeps every VS-only datasheet", async () => {
    const alone = await review([captain])
    const beside = await review([captain, ...squads])
    // Each VS-only squad is read as its VS pick in every read, so it adds the same errors to each event; one read
    // without its VS pick would build no unit and count the datasheet as no longer available there alone.
    const added = beside.errors.map((count, read) => count - alone.errors[read]!)
    expect({ picks: beside.picks, reads: added.length, added: new Set(added).size }).toEqual({
      picks: [
        { entryId: 'captain', choices: { weapon: 'sword' }, vs: { models: { 'host.captain.model': 1 }, options: {} } },
        { entryId: 'vs:host.squad', vs: squad },
        { entryId: 'vs:host.squad', choices: { 'old-slot': '' }, vs: squad },
      ],
      reads: 3,
      added: 1,
    })
  })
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
