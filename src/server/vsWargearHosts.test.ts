import { describe, expect, it } from 'vitest'
import type { RosterPick } from '../core/roster'
import type { LoadedCatalogue } from '../shared/catalogueIndex'
import { calculateRosterPrice } from '../shared/pricing'
import { rosterCombatant } from '../shared/rosterCombatRules'
import { vsRosterData } from '../shared/vsDataLegality'
import { bookOf, categories, onRoster } from './catalogue.fixtures'

// A Champion of Titan that VS Data lets lead Paladin Squads only in Terminator Armour and Strike Squads only without it,
// a specialism its catalogue datasheet has no entry for, so its catalogue tree never carries the armour.
const record = (name: string, data: Record<string, unknown>) => ({ name, data: { formatVersion: 2, ...data } })
const vsRoster = vsRosterData(
  {
    release: 'test',
    rulesVersion: { edition: '11th', update: 'test' },
    unavailable: [],
    points: [],
    definitions: {
      faction: { host: record('Host', {}) },
      unit: {
        'host.champion': record('Champion of Titan', { faction: 'host', keywords: ['INFANTRY', 'CHARACTER'], sizes: [1] }),
        'host.strike': record('Strike Squad', { faction: 'host', keywords: ['INFANTRY'], sizes: [5] }),
        'host.paladins': record('Paladin Squad', { faction: 'host', keywords: ['INFANTRY'], sizes: [5] }),
      },
      model: {
        'host.champion.champion': record('Champion of Titan', { unit: 'host.champion', min: 1, max: 1, wargear: {} }),
        'host.strike.knight': record('Knight', { unit: 'host.strike', min: 5, max: 5, wargear: {} }),
        'host.paladins.paladin': record('Paladin', { unit: 'host.paladins', min: 5, max: 5, wargear: {} }),
      },
      wargear: { 'host.champion.armour': record('Terminator Armour', {}) },
      'roster-option': {
        'host.champion.specialism': record('Specialism', {
          unit: 'host.champion',
          carrier: 'host.champion.champion',
          per: 'carrier',
          choose: { min: 0, max: 1 },
          choices: ['host.champion.armour'],
        }),
      },
      attachment: {
        'host.champion': {
          name: 'Champion of Titan',
          data: {
            unit: 'host.champion',
            conditional: [
              { role: 'leads', units: ['host.strike'], when: { withoutWargear: ['host.champion.armour'] } },
              { role: 'leads', units: ['host.paladins'], when: { withWargear: ['host.champion.armour'] } },
            ],
          },
        },
      },
    },
  },
  {
    books: { cat: 'host' },
    detachments: {},
    units: { champion: 'host.champion', strike: 'host.strike', paladins: 'host.paladins' },
    enhancements: {},
  },
  null,
  (id) => ({ champion: 'Champion of Titan', strike: 'Strike Squad', paladins: 'Paladin Squad' })[id],
)
const book = bookOf({
  selectionEntries: [
    { id: 'champion', name: 'Champion of Titan', type: 'model', categoryLinks: categories('Character') },
    { id: 'strike', name: 'Strike Squad', type: 'unit' },
    { id: 'paladins', name: 'Paladin Squad', type: 'unit' },
  ],
})
const loaded = onRoster(
  { ...book, index: { ...book.index, attachments: vsRoster.attachments, attachmentHosts: vsRoster.attachmentHosts } },
  vsRoster,
) as unknown as LoadedCatalogue
const champion = (armoured: boolean, attachedTo: number): RosterPick => ({
  entryId: 'champion',
  attachedTo,
  vs: { models: { 'host.champion.champion': 1 }, options: armoured ? { 'host.champion.specialism': { 'host.champion.armour': 1 } } : {} },
})
const refusals = (messages: readonly { message: string }[] | undefined) =>
  (messages ?? []).map((error) => error.message).filter((message) => message.startsWith('cannot'))

describe('copies of one Leader whose own wargear changes its hosts', () => {
  const priced = (units: RosterPick[]) =>
    refusals(
      calculateRosterPrice(
        { catalogueId: 'cat', detachmentIds: [], disposition: null, waivedRules: ['warlord'], limit: 2000, units },
        loaded,
        null,
      )?.errors,
    )

  it('checks each copy in a list with its own loadout', () => {
    const units = [{ entryId: 'strike' }, { entryId: 'paladins' }]
    expect([
      priced([...units, champion(true, 1), champion(false, 0)]),
      priced([...units, champion(true, 0), champion(false, 1)]).sort(),
    ]).toEqual([[], ['cannot be attached to Paladin Squad', 'cannot be attached to Strike Squad']])
  })

  it('reads a VS pick its catalogue tree does not hold the wargear of as the list does, in the simulator', () => {
    const simulated = (armoured: boolean) =>
      refusals(
        rosterCombatant(loaded, null, {
          catalogueId: 'cat',
          detachmentIds: [],
          picks: [{ entryId: 'paladins' }, champion(armoured, 0)],
          pickIndex: 0,
        })?.attachmentErrors,
      )
    expect([simulated(true), simulated(false)]).toEqual([[], ['cannot be attached to Paladin Squad']])
  })
})
