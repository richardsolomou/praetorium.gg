import { describe, expect, it } from 'vitest'
import type { LoadedCatalogue } from '../shared/catalogueIndex'
import { rosterCombatant } from '../shared/rosterCombatRules'
import type { LoadedRules } from '../shared/rules'
import { vsCurrentOf } from '../shared/vsCurrent'
import { textFactsOfVsData } from '../shared/vsDataEffects'
import { vsRosterData, vsRosterDefinitions } from '../shared/vsDataLegality'
import { vsProfilesIndex } from '../shared/vsDataProfiles'
import { bookOf, bookWithFacts, categories } from './catalogue.fixtures'

const record = (name: string, data: Record<string, unknown>) => ({ name, data: { formatVersion: 2, ...data } })
const ability = (id: string, name: string, text: string) => ({
  id,
  name,
  typeName: 'Abilities',
  characteristics: [{ name: 'Description', $text: text }],
})

// A Crucible datasheet VS Data prints stat lines for, as the Sentinel Commander. Its catalogue datasheet prints five rules:
// Armour Hunter, which VS Data holds with no reading, as Longstrike's; Iron Resolve, which VS Data holds with a reading of
// its own; Martial Zealot and Dauntless Veteran, which VS
// Data's records give only by the gear the pick may take, by its name and by its record; and Tactical Precision, which
// VS Data holds no record of. Its launcher gives its unit EXPLOSIVES, as an assault launcher does.
describe("a catalogue datasheet's VS pick that VS Data prints stat lines for", () => {
  const feelNoPain = (value: number) => ({
    combat: {
      readings: [{ choices: [{ effects: [{ role: 'defender', attacks: ['ranged', 'melee'], feelNoPain: value }] }], default: 0 }],
      trees: [[{ reading: 0 }]],
      contexts: { 'own.many.known': 0, 'own.one.known': 0 },
    },
  })
  const printed = { 'Armour Hunter': 3, 'Iron Resolve': 2, 'Martial Zealot': 5, 'Dauntless Veteran': 4, 'Tactical Precision': 6 }
  const words = (name: string) => `Each time an attack hits this model, roll one D6 (${name}).`
  const book = bookWithFacts(
    {
      selectionEntries: [
        {
          id: 'sentinel',
          name: 'Sentinel',
          type: 'model',
          categoryLinks: categories('Faction: Host', 'Infantry'),
          profiles: Object.keys(printed).map((name) => ability(`sentinel-${name.split(' ')[1]!.toLowerCase()}`, name, words(name))),
        },
      ],
    },
    Object.fromEntries(Object.entries(printed).map(([name, value]) => [words(name), feelNoPain(value)])),
  )
  const units = { sentinel: 'host.sentinel' }
  const gear = (name: string, rule: string) => record(name, { rules: [`host.sentinel.${rule}`] })
  const vsRoster = vsRosterData(
    {
      release: 'test',
      rulesVersion: { edition: '11th', update: 'test' },
      unavailable: [],
      points: [],
      definitions: {
        faction: { host: record('Host', {}) },
        unit: {
          'host.sentinel': record('Sentinel', {
            faction: 'host',
            keywords: ['INFANTRY'],
            sizes: [1],
            abilities: ['host.sentinel.hunter', 'host.sentinel.resolve'],
          }),
        },
        model: {
          'host.sentinel.model': record('Sentinel', {
            unit: 'host.sentinel',
            min: 1,
            max: 1,
            wargear: { 'host.sentinel.blade': 1, 'host.sentinel.launcher': 1 },
          }),
        },
        wargear: {
          'host.sentinel.blade': record('Blade', {}),
          'host.sentinel.launcher': gear('Launcher', 'explosives'),
          'host.sentinel.banner': gear('Banner', 'zealot'),
          'host.sentinel.laurel': gear('Laurel', 'veteran'),
        },
        'roster-option': {
          'host.sentinel.gear': record('Gear', {
            unit: 'host.sentinel',
            carrier: 'host.sentinel.model',
            per: 'carrier',
            choose: { min: 0, max: 1 },
            choices: ['host.sentinel.banner', 'host.sentinel.laurel'],
          }),
        },
        'unit-profile': { 'host.sentinel': record('Sentinel', { unit: 'host.sentinel', toughness: 4, save: 3, wounds: 5 }) },
        'weapon-profile': {
          'host.sentinel.blade': record('Blade', {
            unit: 'host.sentinel',
            wargear: 'host.sentinel.blade',
            range: 'melee',
            attacks: 4,
            skill: 3,
            strength: 5,
            ap: -1,
            damage: 2,
          }),
        },
      },
    },
    { books: { cat: 'host' }, detachments: {}, units, enhancements: {} },
    null,
    () => 'Sentinel',
  )
  const loaded = {
    ...book,
    vsRoster: {
      ...vsRoster,
      facts: {
        'ability:host.sentinel.explosives': textFactsOfVsData({ grants: { keywords: [{ keyword: 'EXPLOSIVES', to: 'unit' }] } }),
        'ability:host.sentinel.resolve': textFactsOfVsData(feelNoPain(2)),
      },
      // VS Data names Dauntless Veteran's record otherwise, and links the catalogue's copy to it.
      abilities: {
        records: { byId: { 'sentinel-veteran': 'ability:host.sentinel.veteran' }, bySheet: {} },
        names: {
          'host.sentinel.hunter': 'Armour Hunter',
          'host.sentinel.resolve': 'Iron Resolve',
          'host.sentinel.zealot': 'Martial Zealot',
          'host.sentinel.veteran': 'Veteran of the Watch',
          'host.sentinel.explosives': 'Explosives',
        },
      },
    },
    vs: vsCurrentOf(vsRoster, 'mfm-1-7'),
    vsProfiles: vsProfilesIndex(vsRosterDefinitions(vsRoster), units, null, [], () => 'Sentinel'),
  } as unknown as LoadedCatalogue
  const fielded = (taken?: string) =>
    rosterCombatant(loaded, null, {
      catalogueId: 'cat',
      detachmentIds: [],
      picks: [
        { entryId: 'sentinel', vs: { models: {}, options: taken ? { 'host.sentinel.gear': { [`host.sentinel.${taken}`]: 1 } } : {} } },
      ],
      pickIndex: 0,
    })!

  it('fights on the lines VS Data prints, each model on its own line, with the keyword its wargear gives the unit once', () => {
    const sentinel = fielded()
    expect([
      sentinel.selected.profiles.map((profile) => profile.id),
      sentinel.carriers.map((carrier) => [carrier.modelProfileIds, carrier.weapons.flatMap((weapon) => weapon.profileIds ?? [])]),
      sentinel.selected.keywords,
    ]).toEqual([['vs:host.sentinel', 'host.sentinel.blade'], [[['vs:host.sentinel'], ['host.sentinel.blade']]], ['Infantry', 'Explosives']])
  })

  it("reads the printed rules VS Data gives no reading of, its own where it gives one, and those a choice gives while it's taken", () => {
    expect([fielded(), fielded('banner'), fielded('laurel')].map((sentinel) => sentinel.rules.map((rule) => rule.id))).toEqual([
      ['unit:sentinel-hunter', 'unit:vs:host.sentinel.resolve', 'unit:sentinel-precision'],
      ['unit:sentinel-hunter', 'unit:vs:host.sentinel.resolve', 'unit:vs:host.sentinel.zealot', 'unit:sentinel-precision'],
      ['unit:sentinel-hunter', 'unit:vs:host.sentinel.resolve', 'unit:vs:host.sentinel.veteran', 'unit:sentinel-precision'],
    ])
  })
})

// A rule VS Data says fights only by what it grants is applied on the sheet where the sheet already holds every grant, as
// Heralds of the Throne's Fights First, and listed otherwise.
describe('an army rule that fights only by the abilities and keywords it grants', () => {
  const commandRules = {
    factionKeys: new Map(),
    byDetachment: new Map(),
    detachmentDetails: new Map(),
    core: [],
    coreDetails: [],
  } as Partial<LoadedRules> as LoadedRules
  const fightsFirst = { ability: 'Fights First', to: 'unit', named: true }
  const stealth = { ability: 'Stealth', to: 'unit', named: true }
  const grants = (blocks: Record<string, unknown>) => textFactsOfVsData({ combat: null, ...blocks })
  // The Warrior's datasheet holds Fights First and MARKERLIGHT, spelt in another case than VS Data's grants of them.
  const facts = {
    'host.ward': grants({ grants: { abilities: [{ ...fightsFirst, ability: 'fights first' }] } }),
    'host.mark': grants({ grants: { keywords: [{ keyword: 'MARKERLIGHT', to: 'unit' }] } }),
    'host.veil': grants({ grants: { abilities: [stealth] } }),
    'host.flight': grants({ grants: { keywords: [{ keyword: 'FLY', to: 'unit' }] } }),
    'host.pair': grants({ grants: { abilities: [fightsFirst, stealth] } }),
    'host.aegis': grants({ grants: { abilities: [fightsFirst] }, invulnerableSave: { roll: 4 } }),
    'host.murk': grants({ grants: { abilities: [fightsFirst] }, unread: ['murk'] }),
    'host.chosen': grants({ grants: { abilities: [fightsFirst, { ...stealth, picked: { count: 1 } }] } }),
  }
  const ids = Object.keys(facts)
  const vsRoster = vsRosterData(
    {
      release: 'test',
      rulesVersion: { edition: '11th', update: 'test' },
      unavailable: [],
      points: [],
      definitions: { faction: { host: record('Host', { armyRules: ids }) } },
    },
    { books: { cat: 'host' }, detachments: {}, units: {}, enhancements: {} },
    null,
    () => undefined,
  )
  const book = bookOf({
    selectionEntries: [
      {
        id: 'warrior',
        name: 'Warrior',
        type: 'model',
        categoryLinks: categories('Faction: Host', 'Infantry', 'MARKERLIGHT'),
        profiles: [
          ability('warrior-first', 'Fights First', 'This unit fights first.'),
          ability('warrior-stubborn', 'Stubborn', 'This unit holds.'),
        ],
      },
    ],
  })
  const loaded = {
    ...book,
    vsRoster: {
      ...vsRoster,
      facts: Object.fromEntries(Object.entries(facts).map(([id, read]) => [`ability:${id}`, read])),
      abilities: { records: { byId: {}, bySheet: {} }, names: Object.fromEntries(ids.map((id) => [id, id])) },
    },
  } as typeof book

  it('is left to the sheet only where it holds every grant, in any case, and the rule states nothing else that could fight', () =>
    expect(
      rosterCombatant(loaded, commandRules, { catalogueId: 'cat', detachmentIds: [], picks: [{ entryId: 'warrior' }], pickIndex: 0 })!
        .rules.filter((rule) => rule.id.startsWith('army:'))
        .map((rule) => rule.vsDataId),
    ).toEqual(['host.veil', 'host.flight', 'host.pair', 'host.aegis', 'host.murk', 'host.chosen']))
})

// A catalogue datasheet's VS pick that VS Data prints no lines for fights from the catalogue's datasheet. Its Warden holds a
// blade, which the default loadout prints, a pistol, which only a choice of the catalogue's gives it, and a grenade the
// catalogue prints no profile of.
describe("a catalogue datasheet's VS pick that VS Data prints no lines for", () => {
  // A weapon the default loadout prints is one every Warden must take.
  const weapon = (id: string, name: string, range: string, taken = false) => ({
    id,
    name,
    type: 'upgrade' as const,
    ...(taken ? { constraints: [{ id: `${id}-min`, type: 'min' as const, value: 1, field: 'selections', scope: 'parent' }] } : {}),
    profiles: [
      {
        id: `${id}-profile`,
        name,
        typeName: range === 'Melee' ? 'Melee Weapons' : 'Ranged Weapons',
        characteristics: [{ name: 'Range', typeId: 'range', $text: range }],
      },
    ],
  })
  const book = bookOf({
    selectionEntries: [
      {
        id: 'warden',
        name: 'Warden',
        type: 'unit',
        categoryLinks: categories('Faction: Host', 'Infantry'),
        selectionEntries: [
          {
            id: 'warden-model',
            name: 'Warden',
            type: 'model',
            constraints: [{ id: 'warden-model-min', type: 'min', value: 1, field: 'selections', scope: 'parent' }],
            profiles: [{ id: 'warden-line', name: 'Warden', typeName: 'Unit', characteristics: [{ name: 'T', typeId: 't', $text: '4' }] }],
            selectionEntries: [weapon('blade', 'Blade', 'Melee', true), weapon('pistol', 'Pistol', '12"')],
          },
        ],
      },
    ],
  })
  const units = { warden: 'host.warden' }
  const vsRoster = vsRosterData(
    {
      release: 'test',
      rulesVersion: { edition: '11th', update: 'test' },
      unavailable: [],
      points: [],
      definitions: {
        faction: { host: record('Host', {}) },
        unit: { 'host.warden': record('Warden', { faction: 'host', keywords: ['INFANTRY'], sizes: [1] }) },
        model: {
          'host.warden.model': record('Warden', {
            unit: 'host.warden',
            min: 1,
            max: 1,
            wargear: { 'host.warden.blade': 1, 'host.warden.pistol': 1, 'host.warden.grenade': 1 },
          }),
        },
        wargear: {
          'host.warden.blade': record('Blade', {}),
          'host.warden.pistol': record('Pistol', {}),
          'host.warden.grenade': record('Grenade', {}),
        },
      },
    },
    { books: { cat: 'host' }, detachments: {}, units, enhancements: {} },
    null,
    () => 'Warden',
  )
  const loaded = {
    ...book,
    vsRoster,
    vs: vsCurrentOf(vsRoster, 'mfm-1-7'),
    vsProfiles: vsProfilesIndex(vsRosterDefinitions(vsRoster), units, null, [], () => 'Warden'),
  } as unknown as LoadedCatalogue

  it('fires the profiles the catalogue prints of each weapon VS Data arms it with, one only a choice gives among them', () => {
    const warden = rosterCombatant(loaded, null, {
      catalogueId: 'cat',
      detachmentIds: [],
      picks: [{ entryId: 'warden', vs: { models: {}, options: {} } }],
      pickIndex: 0,
    })!
    expect([
      warden.selected.profiles.map((profile) => profile.id),
      warden.carriers.map((carrier) => carrier.weapons.map((held) => [held.name, held.profileIds])),
    ]).toEqual([
      ['warden-line', 'blade-profile', 'pistol-profile'],
      [
        [
          ['Blade', ['blade-profile']],
          ['Pistol', ['pistol-profile']],
          ['Grenade', undefined],
        ],
      ],
    ])
  })
})

// A datasheet VS Data prints lines for, whose entry notes Cold Fervour on each ranged weapon its models carry, as a
// Tempestus squad's. Its pistol only a choice of the catalogue's gives it, so the default loadout prints none; VS Data arms
// its model with one and prints no line for it. The note is a change the entry makes, which the datasheet printed alone,
// with no list around it, doesn't show.
describe("a VS pick's weapon VS Data prints no line for, which the default loadout doesn't print", () => {
  const book = bookOf({
    selectionEntries: [
      {
        id: 'keeper',
        name: 'Keeper',
        type: 'unit',
        categoryLinks: categories('Faction: Host', 'Infantry'),
        modifiers: [
          {
            type: 'append',
            field: 'annotation',
            value: 'Cold Fervour',
            join: ', ',
            affects: 'self.entries.recursive.profiles.Ranged Weapons',
          },
        ],
        selectionEntries: [
          {
            id: 'keeper-model',
            name: 'Keeper',
            type: 'model',
            constraints: [{ id: 'keeper-model-min', type: 'min', value: 1, field: 'selections', scope: 'parent' }],
            profiles: [{ id: 'keeper-line', name: 'Keeper', typeName: 'Unit', characteristics: [{ name: 'T', typeId: 't', $text: '4' }] }],
            selectionEntries: [
              {
                id: 'keeper-pistol',
                name: 'Pistol',
                type: 'upgrade',
                profiles: [
                  {
                    id: 'keeper-pistol-profile',
                    name: 'Pistol',
                    typeName: 'Ranged Weapons',
                    characteristics: [{ name: 'Range', typeId: 'range', $text: '12"' }],
                  },
                ],
              },
            ],
          },
        ],
      },
    ],
  })
  const units = { keeper: 'host.keeper' }
  const vsRoster = vsRosterData(
    {
      release: 'test',
      rulesVersion: { edition: '11th', update: 'test' },
      unavailable: [],
      points: [],
      definitions: {
        faction: { host: record('Host', {}) },
        unit: { 'host.keeper': record('Keeper', { faction: 'host', keywords: ['INFANTRY'], sizes: [1] }) },
        model: {
          'host.keeper.model': record('Keeper', {
            unit: 'host.keeper',
            min: 1,
            max: 1,
            wargear: { 'host.keeper.blade': 1, 'host.keeper.pistol': 1 },
          }),
        },
        wargear: { 'host.keeper.blade': record('Blade', {}), 'host.keeper.pistol': record('Pistol', {}) },
        'unit-profile': { 'host.keeper': record('Keeper', { unit: 'host.keeper', toughness: 4, save: 3, wounds: 5 }) },
        'weapon-profile': {
          'host.keeper.blade': record('Blade', {
            unit: 'host.keeper',
            wargear: 'host.keeper.blade',
            range: 'melee',
            attacks: 4,
            skill: 3,
            strength: 5,
            ap: -1,
            damage: 2,
          }),
        },
      },
    },
    { books: { cat: 'host' }, detachments: {}, units, enhancements: {} },
    null,
    () => 'Keeper',
  )
  const loaded = {
    ...book,
    vsRoster,
    vs: vsCurrentOf(vsRoster, 'mfm-1-7'),
    vsProfiles: vsProfilesIndex(vsRosterDefinitions(vsRoster), units, null, [], () => 'Keeper'),
  } as unknown as LoadedCatalogue

  it('fires it as the datasheet prints it among every weapon it can take, with the notes its entry makes', () => {
    const keeper = rosterCombatant(loaded, null, {
      catalogueId: 'cat',
      detachmentIds: [],
      picks: [{ entryId: 'keeper', vs: { models: {}, options: {} } }],
      pickIndex: 0,
    })!
    const pistol = keeper.carriers.flatMap((carrier) => carrier.weapons).find((held) => held.name === 'Pistol')
    expect(pistol?.profileIds?.map((id) => keeper.selected.profiles.find((profile) => profile.id === id)?.name)).toEqual([
      'Pistol (Cold Fervour)',
    ])
  })
})
