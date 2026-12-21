import { expect, it, vi } from 'vitest'
import { listedDatasheets } from '../shared/cataloguePicker'
import { pickerUnitsFor } from '../shared/pickerUnits'
import { isOfferedToLists } from '../shared/vsDataPicks'
import { calculateRosterPrice } from '../shared/pricing'
import type { LoadedRules } from '../shared/rules'
import { vsRosterData } from '../shared/vsDataLegality'
import { vsCurrentOf } from '../shared/vsCurrent'
import type { PriceInput } from '../contracts/schemas'
import type { CanonicalCatalogue } from '../contracts/catalogue'
import { points, shelfOf } from './catalogue.fixtures'
import type { ReferenceCorpus } from './referenceCorpus'
import { ruleSummaryFinder } from './referenceSummaries'

// The Grenadier Squad's real ID, since the units the builder fields natively are the shipped ones. Skyclaws get one no
// rules version has, so only the copy's own mark leaves it out.
const SKYCLAWS = 'space-wolves.skyclaws-copy'
const GRENADIERS = 'astra-militarum.death-korps-grenadier-squad'
// A copy VS Data marks exact, by an ID no rules version fields natively, so the catalogue still builds it.
const WULFEN = 'space-wolves.wulfen-copy'
// A copy VS Data marks exact that MFM 1.7 held out of the picker until the choice parity enrolled it, by its real ID.
const SERVITORS = 'grey-knights.servitors'
const record = (name: string, data: Record<string, unknown>) => ({ name, data: { formatVersion: 2, ...data } })
// A Legends copy VS Data marks not exact, as the fixture marks Skyclaws and the Grenadier Squad.
const legends = (name: string) => record(name, { faction: 'space-wolves', keywords: ['INFANTRY'], sizes: [5], legends: true, exact: false })
const rosterOf = (unavailable: string[] = []) => ({
  ...vsRosterData(
    {
      release: 'test',
      rulesVersion: { edition: '11th', update: 'MFM 1.6' },
      unavailable,
      points: [],
      definitions: {
        faction: { 'space-wolves': record('Space Wolves', {}) },
        unit: {
          [SKYCLAWS]: legends('Skyclaws'),
          [GRENADIERS]: legends('Death Korps Grenadier Squad'),
          [WULFEN]: record('Wulfen', { faction: 'space-wolves', keywords: ['INFANTRY'], sizes: [5], legends: true, exact: true }),
          [SERVITORS]: record('Servitors', { faction: 'space-wolves', keywords: ['INFANTRY'], sizes: [1], legends: true, exact: true }),
        },
        model: {
          [`${SKYCLAWS}.skyclaw`]: record('Skyclaw', { unit: SKYCLAWS, min: 5, max: 5, wargear: {} }),
          [`${GRENADIERS}.grenadier`]: record('Grenadier', { unit: GRENADIERS, min: 5, max: 5, wargear: {} }),
          [`${WULFEN}.wulfen`]: record('Wulfen', { unit: WULFEN, min: 5, max: 5, wargear: {} }),
          [`${SERVITORS}.servitor`]: record('Servitor', { unit: SERVITORS, min: 1, max: 1, wargear: {} }),
        },
      },
    },
    {
      books: { cat: 'space-wolves' },
      detachments: {},
      units: { skyclaws: SKYCLAWS, grenadiers: GRENADIERS, wulfen: WULFEN, servitors: SERVITORS },
      enhancements: {},
    },
    null,
    (id) =>
      ({
        skyclaws: 'Skyclaws [Legends]',
        grenadiers: 'Death Korps Grenadier Squad [Legends]',
        wulfen: 'Wulfen [Legends]',
        servitors: 'Servitors [Legends]',
      })[id],
  ),
  rulesVersion: 'mfm-1-7',
})
const vsRoster = rosterOf()
const loaded = {
  ...shelfOf({
    selectionEntries: [
      { id: 'skyclaws', name: 'Skyclaws [Legends]', type: 'unit', costs: points(80) },
      { id: 'grenadiers', name: 'Death Korps Grenadier Squad [Legends]', type: 'unit', costs: points(65) },
      { id: 'wulfen', name: 'Wulfen [Legends]', type: 'unit', costs: points(90) },
      { id: 'servitors', name: 'Servitors [Legends]', type: 'unit', costs: points(70) },
      // The catalogue still builds it, but the release has no unit for it, as MFM 1.7 retires the Tactical Squad.
      { id: 'tactical', name: 'Tactical Squad', type: 'unit', costs: points(140) },
    ],
  }),
  vsRoster,
  vs: vsCurrentOf(vsRoster, 'mfm-1-7'),
}
const listed = pickerUnitsFor(loaded, null, 'cat', '').map(({ id }) => id)

it('leaves a datasheet whose unit the rules version offers no list out of the picker', () => {
  expect(listed).not.toContain('skyclaws')
})

it('offers no list a datasheet the current rules version has no unit for', () => {
  expect(listed).not.toContain('tactical')
})

it('still offers a copy that is not exact where the builder fields it natively', () => {
  expect(listed).toContain('grenadiers')
})

// Before the choice parity enrolled the copies MFM 1.7 held, Wulfen were already offered and Servitors were held out.
it('offers a copy marked exact, whether or not the builder fields it natively', () => {
  expect(listed).toContain('wulfen')
  expect(listed).toContain('servitors')
})

it('gates as before where the rules version is read without its read model, from the roster data', () => {
  const { vs: _vs, ...withoutReadModel } = loaded
  expect(isOfferedToLists(withoutReadModel, 'cat', 'skyclaws')).toBe(false)
})

it('offers no list a datasheet whose unit the release holds unavailable', () => {
  const held = rosterOf([GRENADIERS])
  expect(isOfferedToLists({ ...loaded, vsRoster: held, vs: vsCurrentOf(held, 'mfm-1-7') }, 'cat', 'grenadiers')).toBe(false)
})

it('keeps such a datasheet on the reference pages', () => {
  expect(listedDatasheets(loaded, 'cat', { factionCards: true, nonMatchedPlay: true }).map(({ id }) => id)).toContain('skyclaws')
})

const saved: PriceInput = {
  catalogueId: 'cat',
  detachmentIds: [],
  disposition: null,
  limit: 2_000,
  units: [{ entryId: 'skyclaws', models: 5, choices: { wargear: 'claws' } }],
}
const rules = {
  factionKeys: new Map(),
  detachmentReferences: new Map(),
  detachmentDetails: new Map(),
} as Partial<LoadedRules> as LoadedRules

it('reads a saved pick of such a datasheet as no longer available, by its name', () => {
  expect(calculateRosterPrice(saved, loaded, rules)?.errors).toContainEqual({
    entryId: 'skyclaws',
    entryName: 'Skyclaws [Legends]',
    message: 'this saved datasheet is no longer available; choose a current unit',
    picks: [0],
  })
})

it('reads a saved pick of a datasheet the current rules version has no unit for as no longer available, still counted', () => {
  const price = calculateRosterPrice({ ...saved, units: [{ entryId: 'tactical', models: 10 }] }, loaded, rules)
  expect(price?.errors.filter((error) => error.entryId === 'tactical')).toEqual([
    {
      entryId: 'tactical',
      entryName: 'Tactical Squad',
      message: 'this saved datasheet is no longer available; choose a current unit',
      picks: [0],
    },
  ])
  expect(price?.points).toBe(140)
})

// The list still holds the unit, so it counts towards the total and every points cap until the player replaces it.
it('still counts a saved pick of such a datasheet towards the list’s points', () => {
  expect(calculateRosterPrice(saved, loaded, rules)?.points).toBe(80)
})

it('offers a list no copy of such a datasheet to add', () => {
  const limits = calculateRosterPrice({ ...saved, units: [], includeUnitLimits: true }, loaded, rules)?.unitLimits?.map(({ id }) => id)
  expect(limits).toContain('grenadiers')
  expect(limits).not.toContain('skyclaws')
})

it('tells a list holding such a datasheet only that it is no longer available', () => {
  const errors = calculateRosterPrice({ ...saved, units: [{ entryId: 'skyclaws', models: 60 }] }, loaded, rules)?.errors
  expect(errors?.filter((error) => error.entryId === 'skyclaws').map((error) => error.message)).toEqual([
    'this saved datasheet is no longer available; choose a current unit',
  ])
})

const sheet = (id: string, name: string) => ({
  id,
  slug: id,
  name,
  catalogueId: 'cat',
  faction: 'Space Wolves',
  referenceRoute: { catalogueId: 'space-wolves', slug: id },
})
const corpus = {
  catalogue: {
    datasheets: [sheet('skyclaws', 'Skyclaws [Legends]'), sheet('grenadiers', 'Death Korps Grenadier Squad [Legends]')],
    detachments: [],
    ruleDocuments: [],
  } as unknown as CanonicalCatalogue,
  documents: [],
  byId: new Map(),
  revision: 'snapshot',
  summaries: ruleSummaryFinder(null),
} as unknown as ReferenceCorpus
vi.mock('./referenceApi', () => ({ activeReferenceCorpus: async () => corpus, currentFactionIds: async () => new Set(['cat']) }))
vi.mock('./app', () => ({ app: () => ({ catalogueFor: async () => loaded, rulesFor: async () => rules }) }))
vi.mock('./servedVsData', () => ({ servedVsDataUnits: async () => null }))

it('refuses an assistant the options of such a datasheet, as list_units leaves it out', async () => {
  const { unitOptionsFor } = await import('./rosterTools')
  const result = await unitOptionsFor({ faction: 'cat', units: [{ unit: 'skyclaws' }], battleSize: 2_000 })
  expect(result).toMatchObject({ isError: true, content: [{ text: expect.stringContaining('Skyclaws [Legends] is not offered') }] })
})
