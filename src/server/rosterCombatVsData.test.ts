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

// A Crucible datasheet VS Data prints stat lines for, as the Sentinel Commander. Its catalogue datasheet prints four rules:
// Armour Hunter, which VS Data holds with no reading, as Longstrike's; Martial Zealot and Dauntless Veteran, which VS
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
  const printed = { 'Armour Hunter': 3, 'Martial Zealot': 5, 'Dauntless Veteran': 4, 'Tactical Precision': 6 }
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
          'host.sentinel': record('Sentinel', { faction: 'host', keywords: ['INFANTRY'], sizes: [1], abilities: ['host.sentinel.hunter'] }),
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
      facts: { 'ability:host.sentinel.explosives': textFactsOfVsData({ grants: { keywords: [{ keyword: 'EXPLOSIVES', to: 'unit' }] } }) },
      // VS Data names Dauntless Veteran's record otherwise, and links the catalogue's copy to it.
      abilities: {
        records: { byId: { 'sentinel-veteran': 'ability:host.sentinel.veteran' }, bySheet: {} },
        names: {
          'host.sentinel.hunter': 'Armour Hunter',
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

  it("reads the printed rules VS Data gives no reading of, and those its records give by a choice only while it's taken", () => {
    expect([fielded(), fielded('banner'), fielded('laurel')].map((sentinel) => sentinel.rules.map((rule) => rule.id))).toEqual([
      ['unit:sentinel-hunter', 'unit:sentinel-precision'],
      ['unit:sentinel-hunter', 'unit:vs:host.sentinel.zealot', 'unit:sentinel-precision'],
      ['unit:sentinel-hunter', 'unit:vs:host.sentinel.veteran', 'unit:sentinel-precision'],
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
