import { describe, expect, it } from 'vitest'
import { patrolListText, patrolPick } from '../core/combatPatrol'
import { bookOf, onRoster, testVsRoster, vsRecord } from '../server/catalogue.fixtures'
import { combatPatrolsFor, fieldedPatrol, listPatrol } from './combatPatrols'
import { factionIndexFor, factionsFor } from './factionReferences'
import { calculateRosterPrice, savedRosterPriceInput } from './pricing'
import { importRosterFile, pricedRosterExport } from './rosterFiles'

const patrol = (enhancements: { id?: string; name: string; default?: true }[]) => ({
  units: [
    { id: 'lead', name: 'Test Captain', warlord: true, models: [{ name: 'Captain', count: 1, wargear: [{ name: 'Blade', count: 1 }] }] },
    {
      id: 'squad',
      name: 'Test Squad',
      models: [
        { name: 'Sergeant', count: 1, wargear: [{ name: 'Pistol', count: 1 }] },
        {
          name: 'Trooper',
          count: 4,
          wargear: [
            { name: 'Pistol', count: 1 },
            { name: 'Grenade', count: 2 },
          ],
        },
      ],
    },
  ],
  enhancements,
  stratagems: ['Advance'],
})
const chosen = [
  { id: 'marines.strike.relic', name: 'Relic' },
  { id: 'marines.strike.ward', name: 'Ward', default: true as const },
]

/** A book playing `faction`, where Marines have a patrol and Scars, their chapter, have none. */
const loadedAs = (faction: string, enhancements: Parameters<typeof patrol>[0] = chosen) =>
  onRoster(
    bookOf({ id: 'cat', name: 'Test Book', selectionEntries: [{ id: 'squad', name: 'Test Squad', type: 'unit' }] }),
    testVsRoster(
      {
        definitions: {
          faction: { marines: vsRecord('Marines', {}), scars: vsRecord('Scars', { parent: 'marines' }), knights: vsRecord('Knights', {}) },
          detachment: { 'marines.strike': vsRecord('Strike Patrol', { faction: 'marines' }) },
          'combat-patrol': { 'marines.strike': vsRecord('Strike Patrol', patrol(enhancements)) },
        },
      },
      { books: { cat: faction } },
    ),
  )
const id = 'combat-patrol:marines.strike'
const list = (enhancement?: string) => ({
  id: 'roster',
  name: '',
  catalogueId: 'cat',
  detachmentIds: [id],
  disposition: null,
  limit: 0,
  picks: [patrolPick(id, enhancement)],
})

describe('Combat Patrols', () => {
  it('offers a faction its own patrols, a chapter without one its parent’s, and any other faction none', () => {
    const offered = (faction: string) => combatPatrolsFor(loadedAs(faction), 'cat').map((each) => [each.id, each.name])
    expect([offered('marines'), offered('scars'), offered('knights')]).toEqual([[[id, 'Strike Patrol']], [[id, 'Strike Patrol']], []])
  })

  // A list saves the Enhancement by its ID alone, so an ID made up from a name could not go live.
  it('offers no patrol while VS Data gives one of its Enhancements no ID', () => {
    expect(combatPatrolsFor(loadedAs('marines', [chosen[0]!, { name: 'Ward' }]), 'cat')).toEqual([])
  })

  // Reference pages and the app's start read every faction, so a patrol's units there would grow each of them.
  it('counts a patrol’s units in the faction reads, which every page shares, and leaves the units out', () => {
    const loaded = loadedAs('marines')
    const counts = [{ id, name: 'Strike Patrol', units: 2, models: 6 }]
    expect([factionsFor(loaded, null).factions[0]?.patrols, factionIndexFor(loaded, null).factions[0]?.patrols]).toEqual([counts, counts])
  })

  it('prices a patrol at nothing and legal, and one its book no longer offers as a problem to fix', () => {
    const priced = (faction: string) => calculateRosterPrice(savedRosterPriceInput(list()), loadedAs(faction), null)
    expect([priced('marines')?.points, priced('marines')?.errors, priced('marines')?.label]).toEqual([0, [], 'Strike Patrol'])
    expect(priced('knights')?.errors).toHaveLength(1)
  })

  it('fields the patrol’s units with what each kind of model carries, its Warlord and the chosen Enhancement', () => {
    const built = fieldedPatrol(loadedAs('marines'), list('marines.strike.relic'))!.built!
    expect(built.units.map(({ name, models, warlord, modelLines }) => ({ name, models, warlord, modelLines }))).toEqual([
      { name: 'Test Captain', models: 1, warlord: true, modelLines: undefined },
      {
        name: 'Test Squad',
        models: 5,
        warlord: false,
        modelLines: [
          { name: 'Sergeant', models: 1, wargear: [{ name: 'Pistol', count: 1 }] },
          {
            name: 'Trooper',
            models: 4,
            wargear: [
              { name: 'Pistol', count: 4 },
              { name: 'Grenade', count: 8 },
            ],
          },
        ],
      },
    ])
    expect([built.patrolEnhancement, built.detachmentIds]).toEqual(['Relic', [id]])
    // One no Enhancement was picked for plays the patrol's default, and any other list is fielded from its picks.
    expect(fieldedPatrol(loadedAs('marines'), list())!.built!.patrolEnhancement).toBe('Ward')
    expect(fieldedPatrol(loadedAs('marines'), { ...list(), detachmentIds: ['marines.other'] })).toBeNull()
  })

  it('reads its own text export back as the same patrol with the same Enhancement', () => {
    const loaded = loadedAs('marines')
    const { text } = pricedRosterExport({ ...savedRosterPriceInput(list('marines.strike.relic')), name: 'My patrol' }, loaded, null)!.file
    const imported = importRosterFile({ file: text }, loaded, ['Test Book'])
    expect([imported.name, imported.detachmentIds, imported.units, imported.unknown]).toEqual([
      'My patrol',
      [id],
      [patrolPick(id, 'marines.strike.relic')],
      [],
    ])
  })

  it('says which patrol a text names that the faction does not have, and imports none in its place', () => {
    const loaded = loadedAs('marines')
    const other = { ...listPatrol(loaded, list())!, name: 'Lost Patrol' }
    const text = patrolListText({ name: 'My patrol', faction: 'Test Book', picks: [] }, other, '1.0.0')
    const imported = importRosterFile({ file: text }, loaded, ['Test Book'])
    expect([imported.detachmentIds, imported.units, imported.unknown.map(({ name }) => name)]).toEqual([[], [], ['Lost Patrol']])
  })
})
