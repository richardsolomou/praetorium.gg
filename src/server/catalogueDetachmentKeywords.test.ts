import { describe, expect, it } from 'vitest'
import type { RosterPick } from '../core/roster'
import type { LoadedCatalogue } from '../shared/catalogueIndex'
import { calculateRosterPrice } from '../shared/pricing'
import { rosterCombatant } from '../shared/rosterCombatRules'
import { rosterLoadoutDatasheets } from '../shared/rosterReads'
import { vsCurrentOf } from '../shared/vsCurrent'
import { textFactsOfVsData } from '../shared/vsDataEffects'
import { vsRosterData } from '../shared/vsDataLegality'
import { shelfOf } from './catalogue.fixtures'

// A Detachment rule that gives the units it names a keyword the catalogue's datasheets don't hold, as Abhuman Auxiliaries
// gives Ratlings ABHUMAN, read by the rule's VS Data ID. Book 1's Forge gives it too, which a list of this book can only
// store, never buy.
const record = (name: string, data: Record<string, unknown>) => ({ name, data: { formatVersion: 2, ...data } })
const abhuman = (recipients: string[]) =>
  textFactsOfVsData({ grants: { keywords: [{ keyword: 'ABHUMAN', recipientKeywords: recipients, to: 'unit' }] } })
const vsRoster = {
  ...vsRosterData(
    {
      release: 'test',
      rulesVersion: { edition: '11th', update: 'MFM 1.6' },
      unavailable: [],
      points: [],
      definitions: {
        faction: { host: record('Host', {}), other: record('Other', {}) },
        unit: {
          'host.ratlings': record('Ratlings', { faction: 'host', keywords: ['INFANTRY', 'RATLINGS'], sizes: [1] }),
          'host.bullgryns': record('Bullgryns', { faction: 'host', keywords: ['INFANTRY', 'BULLGRYN SQUAD'], sizes: [1] }),
          'host.ogryns': record('Ogryns', { faction: 'host', keywords: ['INFANTRY', 'OGRYN'], sizes: [1] }),
        },
        model: {
          'host.ratlings.model': record('Ratling', { unit: 'host.ratlings', min: 1, max: 1, wargear: {} }),
          'host.bullgryns.model': record('Bullgryn', { unit: 'host.bullgryns', min: 1, max: 1, wargear: {} }),
          'host.ogryns.model': record('Ogryn', { unit: 'host.ogryns', min: 1, max: 1, wargear: {} }),
        },
        detachment: {
          'host.auxiliaries': record('Auxiliaries', { faction: 'host', rules: ['host.auxiliaries.principles'] }),
          'host.plain': record('Plain', { faction: 'host' }),
          'other.forge': record('Forge', { faction: 'other', rules: ['other.forge.boons'] }),
        },
      },
    },
    {
      books: { cat: 'host', 'cat-1': 'other' },
      detachments: { auxiliaries: 'host.auxiliaries', plain: 'host.plain', forge: 'other.forge' },
      units: { ratlings: 'host.ratlings', bullgryns: 'host.bullgryns', ogryns: 'host.ogryns' },
      enhancements: {},
    },
    null,
    (id) => ({ ratlings: 'Ratlings', bullgryns: 'Bullgryns', ogryns: 'Ogryns' })[id],
  ),
  facts: {
    'ability:host.auxiliaries.principles': abhuman(['RATLINGS', 'BULLGRYN SQUAD', 'OGRYN']),
    'ability:other.forge.boons': abhuman(['RATLINGS']),
  },
}
// The catalogue's Ratlings hold no Abhuman keyword; its Bullgryns hold it already, spelt in capitals; its Ogryns lack the
// OGRYN keyword the rule names them by, which VS Data's hold.
const categoryEntries = ['Infantry', 'Ratlings', 'Bullgryn Squad', 'ABHUMAN'].map((name) => ({ id: `keyword-${name}`, name }))
const categoriesOf = (...names: string[]) =>
  names.map((name, at) => ({ id: `link-${name}`, targetId: `keyword-${name}`, name, primary: at === 0 }))
const shelf = shelfOf({
  categoryEntries,
  selectionEntries: [
    { id: 'ratlings', name: 'Ratlings', type: 'unit', categoryLinks: categoriesOf('Infantry', 'Ratlings') },
    { id: 'bullgryns', name: 'Bullgryns', type: 'unit', categoryLinks: categoriesOf('Infantry', 'Bullgryn Squad', 'ABHUMAN') },
    { id: 'ogryns', name: 'Ogryns', type: 'unit', categoryLinks: categoriesOf('Infantry') },
  ],
})
const loaded = { ...shelf, vsRoster, vs: vsCurrentOf(vsRoster, 'mfm-1-7') } as unknown as LoadedCatalogue

const vsPick = (entryId: string): RosterPick => ({ entryId, vs: { models: { [`host.${entryId}.model`]: 1 }, options: {} } })
const sheetKeywords = (pick: RosterPick, detachmentIds: string[]) =>
  rosterLoadoutDatasheets(loaded, { catalogueId: 'cat', entryId: pick.entryId, detachmentIds, picks: [pick], pickIndex: 0 }, null).selected
    ?.keywords ?? []
const cardKeywords = (pick: RosterPick, detachmentIds: string[]) =>
  calculateRosterPrice(
    { catalogueId: 'cat', detachmentIds, disposition: null, waivedRules: ['warlord'], limit: 2000, units: [pick] },
    loaded,
    null,
  )?.units[0]?.keywords ?? []
const holds = (keywords: string[]) => keywords.filter((keyword) => keyword.toLowerCase() === 'abhuman').length

describe('a keyword a Detachment rule gives the units it names', () => {
  it("shows on a VS pick's and a catalogue pick's builder sheet only in a list buying the Detachment", () => {
    expect([
      holds(sheetKeywords(vsPick('ratlings'), ['auxiliaries'])),
      holds(sheetKeywords(vsPick('ratlings'), ['plain'])),
      holds(sheetKeywords({ entryId: 'ratlings' }, ['auxiliaries'])),
      holds(sheetKeywords({ entryId: 'ratlings' }, ['plain'])),
    ]).toEqual([1, 0, 1, 0])
  })

  it("never comes from a Detachment a list stores but its book doesn't offer", () => {
    expect([
      holds(cardKeywords(vsPick('ratlings'), ['auxiliaries'])),
      holds(cardKeywords(vsPick('ratlings'), ['forge'])),
      holds(sheetKeywords(vsPick('ratlings'), ['forge'])),
      holds(cardKeywords({ entryId: 'ratlings' }, ['forge'])),
    ]).toEqual([1, 0, 0, 0])
  })

  it('shows once beside the same keyword the catalogue spells in another case', () => {
    expect([
      holds(sheetKeywords(vsPick('bullgryns'), ['auxiliaries'])),
      holds(sheetKeywords({ entryId: 'bullgryns' }, ['auxiliaries'])),
    ]).toEqual([1, 1])
  })

  it("reaches a VS pick's sheet by the keywords VS Data fields it with, where its catalogue datasheet lacks them", () => {
    expect([
      holds(sheetKeywords(vsPick('ogryns'), ['auxiliaries'])),
      holds(cardKeywords(vsPick('ogryns'), ['auxiliaries'])),
      holds(sheetKeywords({ entryId: 'ogryns' }, ['auxiliaries'])),
    ]).toEqual([1, 1, 0])
  })

  it('reaches each unit the simulator fields from the list, a VS pick by the keywords VS Data fields it with', () => {
    const list = [{ entryId: 'ratlings' }, vsPick('ogryns'), { entryId: 'ogryns' }]
    const fielded = (pickIndex: number) =>
      rosterCombatant(loaded, null, { catalogueId: 'cat', detachmentIds: ['auxiliaries'], picks: list, pickIndex })?.selected.keywords
    expect([0, 1, 2].map(fielded)).toEqual([['Infantry', 'Ratlings', 'Abhuman'], ['Infantry', 'Ogryn', 'Abhuman'], ['Infantry']])
  })
})
