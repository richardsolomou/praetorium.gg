import { expect, it } from 'vitest'
import { listedDatasheets } from '../shared/cataloguePicker'
import { pickerUnitsFor } from '../shared/pickerUnits'
import { calculateRosterPrice } from '../shared/pricing'
import type { LoadedRules } from '../shared/rules'
import { vsRosterData } from '../shared/vsDataLegality'
import type { PriceInput } from '../contracts/schemas'
import { points, shelfOf } from './catalogue.fixtures'

// Real IDs, since the rules version's list of units no list may take is the shipped one.
const SKYCLAWS = 'space-wolves.skyclaws'
const GRENADIERS = 'astra-militarum.death-korps-grenadier-squad'
const record = (name: string, data: Record<string, unknown>) => ({ name, data: { formatVersion: 2, ...data } })
const legends = (name: string) => record(name, { faction: 'space-wolves', keywords: ['INFANTRY'], sizes: [5], legends: true })
const vsRoster = {
  ...vsRosterData(
    {
      release: 'test',
      rulesVersion: { edition: '11th', update: 'MFM 1.6' },
      unavailable: [],
      points: [],
      definitions: {
        faction: { 'space-wolves': record('Space Wolves', {}) },
        unit: { [SKYCLAWS]: legends('Skyclaws'), [GRENADIERS]: legends('Death Korps Grenadier Squad') },
        model: {
          [`${SKYCLAWS}.skyclaw`]: record('Skyclaw', { unit: SKYCLAWS, min: 5, max: 5 }),
          [`${GRENADIERS}.grenadier`]: record('Grenadier', { unit: GRENADIERS, min: 5, max: 5 }),
        },
      },
    },
    { books: { cat: 'space-wolves' }, detachments: {}, units: { skyclaws: SKYCLAWS, grenadiers: GRENADIERS }, enhancements: {} },
    null,
    (id) => ({ skyclaws: 'Skyclaws [Legends]', grenadiers: 'Death Korps Grenadier Squad [Legends]' })[id],
  ),
  rulesVersion: 'mfm-1-6',
}
const loaded = {
  ...shelfOf({
    selectionEntries: [
      { id: 'skyclaws', name: 'Skyclaws [Legends]', type: 'unit', costs: points(80) },
      { id: 'grenadiers', name: 'Death Korps Grenadier Squad [Legends]', type: 'unit', costs: points(65) },
    ],
  }),
  vsRoster,
}
const listed = pickerUnitsFor(loaded, null, 'cat', '').map(({ id }) => id)

it('leaves a datasheet whose unit the rules version offers no list out of the picker', () => {
  expect(listed).not.toContain('skyclaws')
})

it('still offers a Legends datasheet the rules version offers', () => {
  expect(listed).toContain('grenadiers')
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
  })
})

// The list still holds the unit, so it counts towards the total and every points cap until the player replaces it.
it('still counts a saved pick of such a datasheet towards the list’s points', () => {
  expect(calculateRosterPrice(saved, loaded, rules)?.points).toBe(80)
})
