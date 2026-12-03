import { describe, expect, it } from 'vitest'
import { vsTransport } from '../core/transport'
import { datasheetIn } from '../shared/catalogue'
import type { LoadedCatalogue } from '../shared/catalogueIndex'
import { vsCurrentOf } from '../shared/vsCurrent'
import { vsRosterData } from '../shared/vsDataLegality'
import { bookOf, categories } from './catalogue.fixtures'

// A datasheet page in the current rules version reads who a unit joins, who joins it, and what a transport carries from
// its VS Data unit, as its book names it. Here the Priest and the Rhino are named only under their book's own key, as a
// datasheet several books share is, which the indexes keyed by the catalogue's datasheets alone leave out. Keyed
// without a book, the Priest names another army's Priest, whose record leads Gunners, a unit no rules version fields.
const record = (name: string, data: Record<string, unknown>) => ({ name, data: { formatVersion: 2, ...data } })
const rhinoCapacity = { loads: [[{ limit: 12, count: 'models' as const, selectors: ['INFANTRY'] }]] }
const vsRoster = vsRosterData(
  {
    release: 'test',
    rulesVersion: { edition: '11th', update: 'MFM 1.6' },
    unavailable: ['other.gunners'],
    points: [],
    definitions: {
      faction: { host: record('Host', {}), other: record('Other', {}) },
      unit: {
        'host.priest': record('Priest', { faction: 'host', keywords: ['CHARACTER', 'INFANTRY'], sizes: [1] }),
        'host.squad': record('Squad', { faction: 'host', keywords: ['INFANTRY'], sizes: [10] }),
        'host.rhino': record('Rhino', { faction: 'host', keywords: ['VEHICLE', 'TRANSPORT'], sizes: [1] }),
        'other.priest': record('Priest', { faction: 'other', keywords: ['CHARACTER', 'INFANTRY'], sizes: [1] }),
        'other.gunners': record('Gunners', { faction: 'other', keywords: ['INFANTRY'], sizes: [5] }),
      },
      model: {
        'host.priest.model': record('Priest', { unit: 'host.priest', min: 1, max: 1, wargear: {} }),
        'host.squad.model': record('Trooper', { unit: 'host.squad', min: 10, max: 10, wargear: {} }),
        'host.rhino.model': record('Rhino', { unit: 'host.rhino', min: 1, max: 1, wargear: {} }),
      },
      attachment: {
        'host.priest': { name: 'Priest', data: { unit: 'host.priest', leads: ['host.squad'] } },
        'other.priest': { name: 'Priest', data: { unit: 'other.priest', leads: ['other.gunners'] } },
      },
      'transport-profile': { 'host.rhino': record('Rhino', { unit: 'host.rhino', capacity: rhinoCapacity }) },
    },
  },
  {
    books: { cat: 'host' },
    detachments: {},
    units: {
      'cat/priest': 'host.priest',
      priest: 'other.priest',
      squad: 'host.squad',
      'cat/rhino': 'host.rhino',
      gunners: 'other.gunners',
    },
    enhancements: {},
  },
  null,
  (id) => ({ priest: 'Priest', squad: 'Squad', rhino: 'Rhino', gunners: 'Gunners' })[id],
)
const book = bookOf({
  selectionEntries: [
    { id: 'priest', name: 'Priest', type: 'model', categoryLinks: categories('Character') },
    { id: 'squad', name: 'Squad', type: 'unit' },
    { id: 'rhino', name: 'Rhino', type: 'model' },
    { id: 'gunners', name: 'Gunners', type: 'unit' },
  ],
})
const loaded = {
  ...book,
  index: { ...book.index, attachments: vsRoster.attachments, attachmentHosts: vsRoster.attachmentHosts },
  vsRoster,
  vs: vsCurrentOf(vsRoster, 'mfm-1-6'),
} as unknown as LoadedCatalogue

describe("a datasheet page's attachments and transport, read by the VS Data unit its book names", () => {
  it('names the bodyguard a Leader leads', () => {
    expect(datasheetIn(loaded, 'cat', 'priest')?.attachments.map(({ kind, name, entryId }) => [kind, name, entryId])).toEqual([
      ['leader', 'Squad', 'squad'],
    ])
  })

  it("keeps no host only another book's record names", () => {
    expect(datasheetIn(loaded, 'cat', 'priest')?.attachments.map(({ name }) => name)).not.toContain('Gunners')
  })

  it("names the Leader on its bodyguard's page", () => {
    expect(datasheetIn(loaded, 'cat', 'squad')?.leaders.map(({ name, entryId }) => [name, entryId])).toEqual([['Priest', 'priest']])
  })

  it("shows a transport's capacity", () => {
    expect(datasheetIn(loaded, 'cat', 'rhino')?.transportCapacity).toEqual(vsTransport(rhinoCapacity))
  })
})
