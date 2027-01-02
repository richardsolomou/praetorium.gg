import { describe, expect, it } from 'vitest'
import { fieldedPatrolUnit, patrolListText, patrolPick } from '../core/combatPatrol'
import type { CombatPatrolData } from '../core/vsDataConstruction'
import { bookOf, onRoster, testVsRoster } from '../server/catalogue.fixtures'
import { record } from '../core/vsRecord.fixtures'
import { combatPatrolsFor, fieldedPatrol, listPatrol } from './combatPatrols'
import { factionIndexFor, factionsFor } from './factionReferences'
import { calculateRosterPrice } from './pricing'
import { savedRosterPriceInput } from './rosterPriceInput'
import { importRosterFile } from './rosterFiles'
import { pricedRosterExport } from './rosterExport'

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
const loadedAs = (
  faction: string,
  enhancements: Parameters<typeof patrol>[0] = chosen,
  units: CombatPatrolData['units'] = patrol(chosen).units as CombatPatrolData['units'],
  rules?: CombatPatrolData['rules'],
) =>
  onRoster(
    bookOf({ id: 'cat', name: 'Test Book', selectionEntries: [{ id: 'squad', name: 'Test Squad', type: 'unit' }] }),
    testVsRoster(
      {
        definitions: {
          faction: { marines: record('Marines', {}), scars: record('Scars', { parent: 'marines' }), knights: record('Knights', {}) },
          detachment: { 'marines.strike': record('Strike Patrol', { faction: 'marines' }) },
          'combat-patrol': { 'marines.strike': record('Strike Patrol', { ...patrol(enhancements), units, ...(rules ? { rules } : {}) }) },
        },
      },
      { books: { cat: faction } },
    ),
  )
const line = { movement: 6, toughness: 4, save: 3, wounds: 2, leadership: 6, objectiveControl: 2, baseSize: { diameter: 32 } }
/** The patrol's units with the datasheets a later release records. */
const statted: CombatPatrolData['units'] = [
  {
    id: 'lead',
    name: 'Test Captain',
    warlord: true,
    keywords: ['INFANTRY', 'IMPERIUM'],
    factionKeywords: ['IMPERIUM'],
    coreAbilities: [{ ability: 'leader' }, { ability: 'deadly-demise', mortalWounds: 'D3' }],
    leads: ['squad'],
    models: [
      {
        name: 'Captain',
        count: 1,
        wargear: [{ name: 'Blade', count: 1 }],
        profile: {
          ...line,
          wounds: 5,
          invulnerableSave: { roll: 4 },
          baseSize: undefined,
          gaps: [{ field: 'baseSize', reason: 'no-source' }],
        },
      },
    ],
    // One name at range and in melee, as a Sentinel Blade.
    weapons: [
      {
        name: 'Blade',
        profiles: [
          { name: 'Ranged', range: 12, attacks: 2, skill: 2, strength: 4, armourPenetration: 0, damage: 1, keywords: ['ASSAULT'] },
          { name: 'Melee', range: 'melee', attacks: 5, skill: 2, strength: 6, armourPenetration: -2, damage: 2 },
        ],
      },
    ],
  },
  {
    id: 'squad',
    name: 'Test Squad',
    keywords: ['INFANTRY'],
    coreAbilities: [],
    models: [
      {
        name: 'Sergeant',
        count: 1,
        keywords: ['OFFICER'],
        wargear: [
          { name: 'Plasma', count: 1 },
          { name: 'Medi-pack', count: 1 },
        ],
        profile: { ...line, wounds: 3 },
      },
      { name: 'Trooper with Plasma', count: 1, wargear: [{ name: 'Plasma', count: 1 }], profile: line },
      { name: 'Trooper with Rifle', count: 3, wargear: [{ name: 'Rifle', count: 1 }], profile: line },
    ],
    weapons: [
      {
        name: 'Plasma',
        profiles: [
          { name: 'Standard', range: 24, attacks: 1, skill: 3, strength: 7, armourPenetration: -2, damage: 1 },
          { name: 'Supercharge', range: 24, attacks: 1, skill: 3, strength: 8, armourPenetration: -3, damage: 2 },
        ],
      },
      { name: 'Rifle', profiles: [{ range: 24, attacks: 2, skill: 3, strength: 4, armourPenetration: -1, damage: 1 }] },
    ],
  },
]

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

  it('prints each unit’s own datasheet: a line per kind that differs, each weapon with how many carry it, and gaps left out', () => {
    const [captain, squad] = listPatrol(loadedAs('marines', chosen, statted), list())!.units.map(({ sheet }) => sheet!)
    const printed = (sheet: typeof captain) =>
      sheet!.profiles.map(({ name, type, count, values }) => [name, type, count, values.map(({ value }) => value).join(' ')])
    expect(printed(captain)).toEqual([
      ['Captain', 'Unit', undefined, '6" 4 3+ 5 6+ 2 4+'],
      ['Blade', 'Ranged Weapons', 1, '12" 2 2+ 4 0 1 ASSAULT'],
      ['Blade', 'Melee Weapons', 1, 'Melee 5 2+ 6 -2 2'],
    ])
    expect(printed(squad)).toEqual([
      ['Sergeant', 'Unit', undefined, '6" 4 3+ 3 6+ 2 32mm'],
      ['Trooper', 'Unit', undefined, '6" 4 3+ 2 6+ 2 32mm'],
      ['➤ Plasma - Standard', 'Ranged Weapons', 2, '24" 1 3+ 7 -2 1'],
      ['➤ Plasma - Supercharge', 'Ranged Weapons', 2, '24" 1 3+ 8 -3 2'],
      ['Rifle', 'Ranged Weapons', 3, '24" 2 3+ 4 -1 1'],
    ])
    expect([captain!.keywords, captain!.abilities.map(({ name }) => name), captain!.attachments.map(({ name }) => name)]).toEqual([
      ['INFANTRY', 'Faction: IMPERIUM'],
      ['Leader', 'Deadly Demise D3'],
      ['Test Squad'],
    ])
    expect([squad!.keywords, squad!.modelKeywords]).toEqual([['INFANTRY', 'OFFICER'], [{ models: ['Sergeant'], keywords: ['OFFICER'] }]])
    // A release from before VS Data recorded any of it.
    expect(listPatrol(loadedAs('marines'), list())!.units.map(({ sheet }) => sheet)).toEqual([undefined, undefined])
  })

  it('names each rule by the ID its summary is read by: the patrol’s own marked, and one matched play shares as it is', () => {
    const own = (name: string, ruleType: string) => ({
      kind: 'patrol-rule' as const,
      id: `marines.strike.${name.toLowerCase()}`,
      name,
      ruleType,
    })
    const typed = { id: 'marines.strike.advance', name: 'Advance', detachment: 'Strike Patrol', cp: 1, type: null, limit: null }
    const rules = [
      { kind: 'ability' as const, id: 'marines.oath', name: 'Oath', ruleType: 'army-rule' },
      own('Storm', 'detachment-rule'),
      own('Relic', 'enhancement'),
      own('Ward', 'enhancement'),
      { ...own('Advance', 'stratagem'), stratagem: { ...typed, phases: ['movement'], turn: 'own' } },
    ]
    const [captain, squad] = statted
    const units = [{ ...captain!, abilities: [own('Rally', 'unit-ability')] }, squad!]
    const read = listPatrol(loadedAs('marines', chosen, units, rules), list())!
    expect(read).toMatchObject({
      armyRules: [{ id: 'marines.oath', name: 'Oath' }],
      detachmentRules: [{ id: 'patrol-rule:marines.strike.storm', name: 'Storm' }],
      enhancements: [{ rule: 'patrol-rule:marines.strike.relic' }, { rule: 'patrol-rule:marines.strike.ward' }],
      stratagems: [
        { key: 'patrol-rule:marines.strike.advance', name: 'Advance', cp: 1, limit: 'phase', phases: ['movement'], turn: 'your-turn' },
      ],
    })
    expect(read.units[0]!.sheet!.abilities.at(-1)).toMatchObject({ name: 'Rally', vsDataId: 'patrol-rule:marines.strike.rally' })
  })

  it('freezes the wounds a battle counts, on each kind of model where they differ', () => {
    const [captain, squad] = fieldedPatrol(loadedAs('marines', chosen, statted), list())!.built!.units
    expect([captain!.wounds, squad!.wounds, squad!.modelLines!.map(({ wounds }) => wounds)]).toEqual([5, undefined, [3, 2, 2]])
  })

  // A battle holds no stat line, so one begun before the patrol had any reads them from the patrol as it is now.
  it('finds a battle unit’s datasheet by its place, or by its name once the patrol’s units have moved', () => {
    const units = fieldedPatrol(loadedAs('marines'), list())!.built!.units
    const now = listPatrol(loadedAs('marines', chosen, statted), list())!
    const found = (patrolNow: Parameters<typeof fieldedPatrolUnit>[0]) =>
      units.map((unit) => fieldedPatrolUnit(patrolNow, unit)?.sheet?.name)
    expect(found(now)).toEqual(['Test Captain', 'Test Squad'])
    expect(found({ units: now.units.toReversed() })).toEqual(['Test Captain', 'Test Squad'])
    expect(found({ units: now.units.slice(0, 1) })).toEqual(['Test Captain', undefined])
    expect(found(undefined)).toEqual([undefined, undefined])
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
