import { describe, expect, it } from 'vitest'
import { vsTransport } from '../core/transport'
import type { LoadedCatalogue } from '../shared/catalogueIndex'
import { calculateRosterPrice } from '../shared/pricing'
import { unitBattleDetailsIn } from '../shared/unitBattleDetails'
import { attachmentIndexFor } from '../shared/vsBookAttachments'
import { vsCurrentOf } from '../shared/vsCurrent'
import { vsTransportsIndex } from '../shared/vsDataAttachments'
import { vsRosterData, vsRosterDefinitions } from '../shared/vsDataLegality'
import { vsProfilesIndex } from '../shared/vsDataProfiles'
import { categories, shelfOf } from './catalogue.fixtures'

// A Priest and a Corvus defined in another army's book (Book 1) and linked into this one, as the Imperial Agents' are into
// the Sisters' and the Deathwatch's: keyed without a book each is the other army's unit, and this book's own key makes it
// its own, which a list of this book reads, card and check alike, and a battle freezes.
const record = (name: string, data: Record<string, unknown>) => ({ name, data: { formatVersion: 2, ...data } })
const hostCapacity = { loads: [[{ limit: 12, count: 'models' as const, selectors: ['INFANTRY'] }]] }
const otherCapacity = { loads: [[{ limit: 14, count: 'models' as const, selectors: ['INFANTRY'] }]] }
const units: Record<string, [name: string, faction: string, keywords: string[], abilities?: string[]]> = {
  'host.priest': ['Priest', 'host', ['CHARACTER', 'INFANTRY']],
  'other.priest': ['Priest', 'other', ['CHARACTER', 'INFANTRY']],
  'host.squad': ['Squad', 'host', ['INFANTRY']],
  'other.agents-squad': ['Agents Squad', 'other', ['INFANTRY']],
  'host.corvus': ['Corvus', 'host', ['VEHICLE', 'TRANSPORT'], ['host.corvus.transport']],
  'other.corvus': ['Corvus', 'other', ['VEHICLE', 'TRANSPORT'], ['other.corvus.transport']],
}
const ids = {
  books: { cat: 'host', 'cat-1': 'other' },
  detachments: {},
  units: {
    squad: 'host.squad',
    'agents-squad': 'other.agents-squad',
    priest: 'other.priest',
    'cat/priest': 'host.priest',
    corvus: 'other.corvus',
    'cat/corvus': 'host.corvus',
  },
  enhancements: {},
}
const catalogueName = (id: string) => ({ squad: 'Squad', 'agents-squad': 'Agents Squad', priest: 'Priest', corvus: 'Corvus' })[id]
const vsRoster = vsRosterData(
  {
    release: 'test',
    rulesVersion: { edition: '11th', update: 'MFM 1.6' },
    unavailable: [],
    points: [],
    definitions: {
      faction: { host: record('Host', {}), other: record('Other', {}) },
      unit: Object.fromEntries(
        Object.entries(units).map(([id, [name, faction, keywords, abilities]]) => [
          id,
          record(name, { faction, keywords, sizes: [1], ...(abilities ? { abilities } : {}) }),
        ]),
      ),
      model: Object.fromEntries(
        Object.entries(units).map(([id, [name]]) => [`${id}.model`, record(name, { unit: id, min: 1, max: 1, wargear: {} })]),
      ),
      'unit-profile': Object.fromEntries(
        Object.entries(units).map(([id, [name]]) => [id, record(name, { unit: id, toughness: 9, save: 3, wounds: 10 })]),
      ),
      'transport-profile': {
        'host.corvus': record('Corvus', { unit: 'host.corvus', capacity: hostCapacity }),
        'other.corvus': record('Corvus', { unit: 'other.corvus', capacity: otherCapacity }),
      },
      attachment: {
        'host.priest': { name: 'Priest', data: { unit: 'host.priest', leads: ['host.squad'] } },
        'other.priest': { name: 'Priest', data: { unit: 'other.priest', supports: ['other.agents-squad'] } },
      },
    },
  },
  ids,
  null,
  catalogueName,
)
const shelf = shelfOf(
  {
    selectionEntries: [{ id: 'squad', name: 'Squad', type: 'unit' }],
    catalogueLinks: [{ targetId: 'cat-1', importRootEntries: true }],
  },
  {
    selectionEntries: [
      { id: 'priest', name: 'Priest', type: 'model', categoryLinks: categories('Character') },
      { id: 'agents-squad', name: 'Agents Squad', type: 'unit' },
      { id: 'corvus', name: 'Corvus', type: 'model' },
    ],
  },
)
const definitions = vsRosterDefinitions(vsRoster)
const loaded = {
  ...shelf,
  index: { ...shelf.index, attachments: vsRoster.attachments, attachmentHosts: vsRoster.attachmentHosts },
  vsRoster: {
    ...vsRoster,
    abilities: { records: {}, names: { 'host.corvus.transport': 'Transport', 'other.corvus.transport': 'Transport' } },
  },
  vs: vsCurrentOf(vsRoster, 'mfm-1-6'),
  vsProfiles: {
    ...vsProfilesIndex(definitions, ids.units, null, [], catalogueName),
    transports: vsTransportsIndex(definitions, ids.units, null),
  },
} as unknown as LoadedCatalogue

describe("a datasheet another army's book defines, as this book's list reads it", () => {
  it('freezes the transport capacity this book gives it for a battle', () => {
    expect(unitBattleDetailsIn(loaded, 'cat', ['corvus'])[0]?.transportCapacity).toEqual(vsTransport(hostCapacity))
  })

  it("shows the attachment on its card that the list's check reads, though the pick names the other book", () => {
    const price = calculateRosterPrice(
      {
        catalogueId: 'cat',
        detachmentIds: [],
        disposition: null,
        waivedRules: ['warlord'],
        limit: 2000,
        units: [
          { entryId: 'squad', vs: { models: { 'host.squad.model': 1 }, options: {} } },
          { entryId: 'priest', catalogueId: 'cat-1', attachedTo: 0 },
        ],
      },
      loaded,
      null,
    )
    expect({
      card: [price?.units[1]?.attachment?.kind, price?.units[1]?.attachment?.targets],
      check: (price?.errors ?? []).filter((error) => error.message.startsWith('cannot')).map((error) => error.message),
    }).toEqual({ card: ['leader', ['Squad']], check: [] })
  })

  it("reads the book's own records for its ID as the index holds it, prefixed or bare, and the served ones for a book it doesn't hold", () => {
    // The same books as a rules version's files name them, `mfm-1-6~cat`, as an index built from them holds them.
    const prefixed = shelfOf(
      { id: 'mfm-1-6~cat', selectionEntries: [{ id: 'squad', name: 'Squad', type: 'unit' }] },
      { id: 'mfm-1-6~cat-1', selectionEntries: [{ id: 'priest', name: 'Priest', type: 'model', categoryLinks: categories('Character') }] },
    )
    const versioned = {
      ...loaded,
      index: { ...prefixed.index, attachments: vsRoster.attachments, attachmentHosts: vsRoster.attachmentHosts },
    }
    const priestIn = (catalogueId: string) => attachmentIndexFor(versioned as LoadedCatalogue, catalogueId).attachments?.priest?.kind
    expect([priestIn('mfm-1-6~cat'), priestIn('cat'), priestIn('made-up')]).toEqual(['leader', 'leader', 'support'])
  })
})
