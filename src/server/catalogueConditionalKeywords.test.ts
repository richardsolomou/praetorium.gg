import { describe, expect, it } from 'vitest'
import type { RosterPick } from '../core/roster'
import type { LoadedCatalogue } from '../shared/catalogueIndex'
import { pickerUnitsFor } from '../shared/pickerUnits'
import { calculateRosterPrice } from '../shared/pricing'
import { rosterDatasheetContext } from '../shared/rosterDatasheetContext'
import { rosterDatasheet, rosterLoadoutDatasheets } from '../shared/rosterReads'
import { vsCurrentOf } from '../shared/vsCurrent'
import { vsRosterData } from '../shared/vsDataLegality'
import { shelfOf } from './catalogue.fixtures'

// Catalogue picks whose catalogue keywords hold one their VS Data unit grants only conditionally: Tempestus Scions are
// BATTLELINE only in Bridgehead Strike with a Command Squad's Tempestor Prime as the Warlord, Troupe in either of two
// Detachments, and Bloodletters, which another army's book (Book 1) allies into its lists, SHADOW LEGION only in that
// book's Shadow Legion. A list that doesn't meet any of a keyword's conditions reads the pick without it.
const record = (name: string, data: Record<string, unknown>) => ({ name, data: { formatVersion: 2, ...data } })
const unit = (name: string, keywords: string[], extra: Record<string, unknown> = {}) =>
  record(name, { faction: 'host', keywords, sizes: [1], ...extra })
const model = (name: string, unitId: string, extra: Record<string, unknown> = {}) =>
  record(name, { unit: unitId, min: 1, max: 1, wargear: {}, ...extra })
const vsRoster = vsRosterData(
  {
    release: 'test',
    rulesVersion: { edition: '11th', update: 'MFM 1.6' },
    unavailable: [],
    points: [],
    definitions: {
      faction: { host: record('Host', {}), other: record('Other', {}) },
      unit: {
        'host.scions': unit('Scions', ['INFANTRY', 'IMPERIUM'], {
          conditionalKeywords: [{ keywords: ['BATTLELINE'], when: { detachment: 'host.bridgehead', warlord: 'host.command.prime' } }],
        }),
        'host.command': unit('Command Squad', ['INFANTRY', 'IMPERIUM'], { sizes: [5] }),
        'host.greyfax': unit('Greyfax', ['CHARACTER', 'INFANTRY', 'IMPERIUM']),
        'host.troupe': unit('Troupe', ['INFANTRY'], {
          conditionalKeywords: [
            { keywords: ['BATTLELINE'], when: { detachment: 'host.webway' } },
            { keywords: ['BATTLELINE'], when: { detachment: 'host.brood' } },
          ],
        }),
        'host.bloodletters': unit('Bloodletters', ['INFANTRY', 'DAEMON'], {
          conditionalKeywords: [{ keywords: ['SHADOW LEGION'], when: { detachment: 'other.shadow-legion' } }],
        }),
        'other.legionaries': record('Legionaries', { faction: 'other', keywords: ['INFANTRY'], sizes: [1] }),
      },
      model: {
        'host.scions.model': model('Scion', 'host.scions'),
        // The squad's Tempestor Prime is its CHARACTER, which holds the Warlord where the catalogue's toggle names no model.
        'host.command.prime': model('Tempestor Prime', 'host.command', { keywords: ['CHARACTER'] }),
        'host.command.trooper': model('Tempestus Scion', 'host.command', { min: 4, max: 4 }),
        'host.greyfax.model': model('Greyfax', 'host.greyfax'),
        'host.troupe.model': model('Player', 'host.troupe'),
        'host.bloodletters.model': model('Bloodletter', 'host.bloodletters'),
        'other.legionaries.model': model('Legionary', 'other.legionaries'),
      },
      detachment: {
        'host.bridgehead': record('Bridgehead Strike', { faction: 'host' }),
        'host.webway': record('Ghosts of the Webway', { faction: 'host' }),
        'host.brood': record("Serpent's Brood", { faction: 'host' }),
        'other.shadow-legion': record('Shadow Legion', { faction: 'other' }),
        'other.warband': record('Warband', { faction: 'other' }),
      },
      attachment: {
        'host.greyfax': {
          name: 'Greyfax',
          data: { unit: 'host.greyfax', conditional: [{ role: 'leads', keywords: ['BATTLELINE', 'IMPERIUM', 'INFANTRY'] }] },
        },
      },
    },
  },
  {
    books: { cat: 'host', 'cat-1': 'other' },
    detachments: {
      bridgehead: 'host.bridgehead',
      webway: 'host.webway',
      brood: 'host.brood',
      'shadow-legion': 'other.shadow-legion',
      warband: 'other.warband',
    },
    units: {
      scions: 'host.scions',
      command: 'host.command',
      greyfax: 'host.greyfax',
      troupe: 'host.troupe',
      bloodletters: 'host.bloodletters',
      legionaries: 'other.legionaries',
    },
    enhancements: {},
  },
  null,
  (id) =>
    ({
      scions: 'Scions',
      command: 'Command Squad',
      greyfax: 'Greyfax',
      troupe: 'Troupe',
      bloodletters: 'Bloodletters',
      legionaries: 'Legionaries',
    })[id],
)
// The catalogue's datasheets hold the keywords as categories, the conditional ones whatever the list.
const keywords = ['Battleline', 'Imperium', 'Infantry', 'Character', 'Daemon', 'Shadow Legion']
const categoryEntries = keywords.map((name) => ({ id: `keyword-${name}`, name }))
const categoriesOf = (...names: string[]) =>
  names.map((name, at) => ({ id: `link-${name}`, targetId: `keyword-${name}`, name, primary: at === 0 }))
const shelf = shelfOf(
  {
    categoryEntries,
    selectionEntries: [
      { id: 'scions', name: 'Scions', type: 'unit', categoryLinks: categoriesOf('Battleline', 'Imperium', 'Infantry') },
      {
        id: 'command',
        name: 'Command Squad',
        type: 'unit',
        categoryLinks: categoriesOf('Imperium', 'Infantry'),
        selectionEntries: [{ id: 'command-warlord', name: 'Warlord', type: 'upgrade' }],
      },
      { id: 'greyfax', name: 'Greyfax', type: 'model', categoryLinks: categoriesOf('Character', 'Imperium', 'Infantry') },
      { id: 'troupe', name: 'Troupe', type: 'unit', categoryLinks: categoriesOf('Battleline', 'Infantry') },
      { id: 'bloodletters', name: 'Bloodletters', type: 'unit', categoryLinks: categoriesOf('Daemon', 'Infantry', 'Shadow Legion') },
    ],
  },
  {
    categoryEntries,
    selectionEntries: [{ id: 'legionaries', name: 'Legionaries', type: 'unit', categoryLinks: categoriesOf('Infantry') }],
  },
)
const loaded = {
  ...shelf,
  index: { ...shelf.index, attachments: vsRoster.attachments, attachmentHosts: vsRoster.attachmentHosts },
  vsRoster,
  vs: vsCurrentOf(vsRoster, 'mfm-1-7'),
} as unknown as LoadedCatalogue

const priced = (units: RosterPick[], detachmentIds: string[], catalogueId = 'cat') =>
  calculateRosterPrice({ catalogueId, detachmentIds, disposition: null, waivedRules: ['warlord'], limit: 2000, units }, loaded, null)
const shows = (keyword: string, units: RosterPick[], detachmentIds: string[], catalogueId?: string) =>
  priced(units, detachmentIds, catalogueId)
    ?.units.find((card) => card.entryId === units[0]!.entryId)
    ?.keywords.includes(keyword)

describe('a catalogue pick holding a keyword its VS Data unit grants only conditionally', () => {
  it('lets a keyword Leader join it only where the list meets the condition, with a catalogue Tempestor Prime as the Warlord', () => {
    const command = (warlord: boolean): RosterPick => ({ entryId: 'command', toggles: { 'command-warlord': warlord ? 1 : 0 } })
    const refusals = (detachmentIds: string[], warlord: boolean) =>
      (priced([{ entryId: 'scions' }, { entryId: 'greyfax', attachedTo: 0 }, command(warlord)], detachmentIds)?.attachmentErrors ?? []).map(
        (error) => error.message,
      )
    expect([refusals([], true), refusals(['bridgehead'], false), refusals(['bridgehead'], true)]).toEqual([
      ['cannot be attached to Scions'],
      ['cannot be attached to Scions'],
      [],
    ])
  })

  it('keeps a keyword any of whose Detachments the list buys, and drops it where it buys none', () => {
    const troupe = [{ entryId: 'troupe' }]
    expect([shows('Battleline', troupe, ['webway']), shows('Battleline', troupe, ['brood']), shows('Battleline', troupe, [])]).toEqual([
      true,
      true,
      false,
    ])
  })

  it("reads a Detachment by the list's own book: an ally keeps it in that book's Detachment, a list storing it from another book doesn't", () => {
    const bloodletters = { entryId: 'bloodletters', catalogueId: 'cat' }
    expect([
      // Bloodletters allied into Book 1's list in its Shadow Legion.
      shows('Shadow Legion', [bloodletters, { entryId: 'legionaries' }], ['shadow-legion'], 'cat-1'),
      // A stale list of their own book storing Book 1's Shadow Legion, which their book doesn't offer, so doesn't buy.
      shows('Shadow Legion', [bloodletters], ['shadow-legion']),
      shows('Shadow Legion', [bloodletters], []),
    ]).toEqual([true, false, false])
  })
})

describe('a catalogue pick holding a keyword its VS Data unit grants only conditionally, on its sheet and in the picker', () => {
  it("shows the keyword on the builder's sheet and the print pack's only where the list meets the condition", () => {
    // The builder and the print pack read a pick's sheet with the pick's own book, and name the list's book beside it.
    const sheetShows = (listCatalogueId: string, picks: RosterPick[], detachmentIds: string[]) =>
      rosterLoadoutDatasheets(
        loaded,
        { catalogueId: 'cat', listCatalogueId, entryId: 'bloodletters', detachmentIds, picks, pickIndex: 0 },
        null,
      ).selected?.keywords.includes('Shadow Legion')
    // A pick the builder adds carries its list's own book; allied into Book 1's list, its own book beside Book 1's units.
    const own = { entryId: 'bloodletters', catalogueId: 'cat' }
    const allied = [own, { entryId: 'legionaries', catalogueId: 'cat-1' }]
    expect([
      // Allied into Book 1's list, judged by that list's Detachments: its Shadow Legion keeps the keyword, its Warband doesn't.
      sheetShows('cat-1', allied, ['shadow-legion']),
      sheetShows('cat-1', allied, ['warband']),
      // A stale list of their own book storing Book 1's Shadow Legion, which their book doesn't buy.
      sheetShows('cat', [own], ['shadow-legion']),
      sheetShows('cat', [own], []),
    ]).toEqual([true, false, false, false])
  })

  it('shows the keyword on the datasheet a list opens for the pick only where the list meets the condition', () => {
    const datasheetShows = (detachmentIds: string[]) => {
      const picks = [
        { entryId: 'bloodletters', catalogueId: 'cat' },
        { entryId: 'legionaries', catalogueId: 'cat-1' },
      ]
      const data = { catalogueId: 'cat', listCatalogueId: 'cat-1', entryId: 'bloodletters', detachmentIds, picks, pickIndex: 0 }
      return rosterDatasheet(loaded, data, () => rosterDatasheetContext(loaded, data), false, null)?.keywords.includes('Shadow Legion')
    }
    expect([datasheetShows(['shadow-legion']), datasheetShows(['warband'])]).toEqual([true, false])
  })

  it("finds a datasheet by the keyword in the picker's search only where a list's Detachments meet a grant of it", () => {
    const found = (entryId: string, keyword: string, detachmentIds: string[]) =>
      pickerUnitsFor(loaded, null, 'cat', '', undefined, [], detachmentIds)
        .find((picked) => picked.id === entryId)
        ?.search?.keywords.includes(keyword)
    expect([
      found('troupe', 'Battleline', ['webway']),
      found('troupe', 'Battleline', ['brood']),
      found('troupe', 'Battleline', []),
      // A grant asking for the Warlord as well may yet be met, as the picker reads no units, but its Detachment must be.
      found('scions', 'Battleline', ['bridgehead']),
      found('scions', 'Battleline', []),
    ]).toEqual([true, true, false, true, false])
  })

  it("answers a picker query by the keywords the list's Detachments leave a datasheet", () => {
    const matches = (detachmentIds: string[]) =>
      pickerUnitsFor(loaded, null, 'cat', 'battleline', undefined, [], detachmentIds).some((picked) => picked.id === 'troupe')
    expect([matches(['webway']), matches([])]).toEqual([true, false])
  })
})
