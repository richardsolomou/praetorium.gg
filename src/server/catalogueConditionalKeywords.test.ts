import { describe, expect, it } from 'vitest'
import type { RosterPick } from '../core/roster'
import type { LoadedCatalogue } from '../shared/catalogueIndex'
import { calculateRosterPrice } from '../shared/pricing'
import { vsCurrentOf } from '../shared/vsCurrent'
import { vsRosterData } from '../shared/vsDataLegality'
import { shelfOf } from './catalogue.fixtures'

// Catalogue picks whose catalogue keywords hold one their VS Data unit grants only conditionally, as Tempestus Scions are
// BATTLELINE only in Bridgehead Strike with a Command Squad's Tempestor Prime as the Warlord, and Bloodletters SHADOW
// LEGION only in Shadow Legion. A list that doesn't meet the condition reads them without it.
const record = (name: string, data: Record<string, unknown>) => ({ name, data: { formatVersion: 2, ...data } })
const vsRoster = vsRosterData(
  {
    release: 'test',
    rulesVersion: { edition: '11th', update: 'MFM 1.6' },
    unavailable: [],
    points: [],
    definitions: {
      faction: { host: record('Host', {}) },
      unit: {
        'host.scions': record('Scions', {
          faction: 'host',
          keywords: ['INFANTRY', 'IMPERIUM'],
          sizes: [1],
          conditionalKeywords: [{ keywords: ['BATTLELINE'], when: { detachment: 'host.bridgehead', warlord: 'host.command.prime' } }],
        }),
        'host.command': record('Command Squad', { faction: 'host', keywords: ['INFANTRY', 'IMPERIUM'], sizes: [1] }),
        'host.greyfax': record('Greyfax', { faction: 'host', keywords: ['CHARACTER', 'INFANTRY', 'IMPERIUM'], sizes: [1] }),
        'host.bloodletters': record('Bloodletters', {
          faction: 'host',
          keywords: ['INFANTRY', 'DAEMON'],
          sizes: [1],
          conditionalKeywords: [{ keywords: ['SHADOW LEGION'], when: { detachment: 'host.shadow-legion' } }],
        }),
      },
      model: {
        'host.scions.model': record('Scion', { unit: 'host.scions', min: 1, max: 1, wargear: {} }),
        'host.command.prime': record('Tempestor Prime', { unit: 'host.command', min: 1, max: 1, wargear: {} }),
        'host.greyfax.model': record('Greyfax', { unit: 'host.greyfax', min: 1, max: 1, wargear: {} }),
        'host.bloodletters.model': record('Bloodletter', { unit: 'host.bloodletters', min: 1, max: 1, wargear: {} }),
      },
      detachment: {
        'host.bridgehead': record('Bridgehead Strike', { faction: 'host' }),
        'host.shadow-legion': record('Shadow Legion', { faction: 'host' }),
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
    books: { cat: 'host' },
    detachments: { bridgehead: 'host.bridgehead', 'shadow-legion': 'host.shadow-legion' },
    units: { scions: 'host.scions', command: 'host.command', greyfax: 'host.greyfax', bloodletters: 'host.bloodletters' },
    enhancements: {},
  },
  null,
  (id) => ({ scions: 'Scions', command: 'Command Squad', greyfax: 'Greyfax', bloodletters: 'Bloodletters' })[id],
)
// The catalogue's datasheets hold the keywords as categories, the conditional ones whatever the list.
const keywords = ['Battleline', 'Imperium', 'Infantry', 'Character', 'Daemon', 'Shadow Legion']
const categoriesOf = (...names: string[]) =>
  names.map((name, at) => ({ id: `link-${name}`, targetId: `keyword-${name}`, name, primary: at === 0 }))
const shelf = shelfOf({
  categoryEntries: keywords.map((name) => ({ id: `keyword-${name}`, name })),
  selectionEntries: [
    { id: 'scions', name: 'Scions', type: 'unit', categoryLinks: categoriesOf('Battleline', 'Imperium', 'Infantry') },
    { id: 'command', name: 'Command Squad', type: 'unit', categoryLinks: categoriesOf('Imperium', 'Infantry') },
    { id: 'greyfax', name: 'Greyfax', type: 'model', categoryLinks: categoriesOf('Character', 'Imperium', 'Infantry') },
    { id: 'bloodletters', name: 'Bloodletters', type: 'unit', categoryLinks: categoriesOf('Daemon', 'Infantry', 'Shadow Legion') },
  ],
})
const loaded = {
  ...shelf,
  index: { ...shelf.index, attachments: vsRoster.attachments, attachmentHosts: vsRoster.attachmentHosts },
  vsRoster,
  vs: vsCurrentOf(vsRoster, 'mfm-1-6'),
} as unknown as LoadedCatalogue

const priced = (units: RosterPick[], detachmentIds: string[]) =>
  calculateRosterPrice({ catalogueId: 'cat', detachmentIds, disposition: null, waivedRules: ['warlord'], limit: 2000, units }, loaded, null)

describe('a catalogue pick holding a keyword its VS Data unit grants only conditionally', () => {
  it('lets a keyword Leader join it only where the list meets the condition', () => {
    // A Command Squad whose Tempestor Prime is the Warlord, as VS Data's condition names it.
    const prime: RosterPick = {
      entryId: 'command',
      vs: { models: { 'host.command.prime': 1 }, options: {}, warlord: 'host.command.prime' },
    }
    const refusals = (detachmentIds: string[]) =>
      (priced([{ entryId: 'scions' }, { entryId: 'greyfax', attachedTo: 0 }, prime], detachmentIds)?.errors ?? [])
        .map((error) => error.message)
        .filter((message) => message.startsWith('cannot'))
    expect([refusals([]), refusals(['bridgehead'])]).toEqual([['cannot be attached to Scions'], []])
  })

  it('shows the keyword on its card only where the list meets the condition', () => {
    const shown = (detachmentIds: string[]) =>
      priced([{ entryId: 'bloodletters' }], detachmentIds)?.units[0]?.keywords.includes('Shadow Legion')
    expect([shown([]), shown(['shadow-legion'])]).toEqual([false, true])
  })
})
