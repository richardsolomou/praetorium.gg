import { describe, expect, it } from 'vitest'
import { compileCanonicalCatalogue } from './canonicalCatalogue'
import { vsRosterDefinitions } from '../shared/vsDataLegality'
import { vsProfilesIndex } from '../shared/vsDataProfiles'
import { frozenNameIn, legacyUnitIds } from './vsDataPoints'
import { intercessorSquad, spaceMarines, VS_ONLY_RULES_VERSION, vsOnlyLoaded, vsOnlyProfiled } from './vsOnly.fixtures'

// A datasheet page of a rules version VS Data alone defines prints its stat and weapon lines, keywords, wargear options and
// what a transport carries from the unit's VS Data records.
const record = (name: string, data: Record<string, unknown> = {}) => ({ name, data: { formatVersion: 2, ...data } })
const squad = intercessorSquad.unit
const wargear = (name: string) => `${squad}.${name}`
const rhino = { entryId: 'efc9-2aff-c5b-6790', unit: 'space-marines.rhino' } as const
const gun = { range: 24, attacks: 2, skill: 3, strength: 4, armourPenetration: -1, damage: 1 }
const released = vsOnlyLoaded({
  definitions: {
    unit: {
      [rhino.unit]: record('Rhino', {
        faction: spaceMarines.faction,
        coreAbilities: [],
        factionKeywords: ['ADEPTUS ASTARTES'],
        keywords: ['VEHICLE', 'TRANSPORT', 'IMPERIUM', 'ADEPTUS ASTARTES', 'RHINO'],
        sizes: [1],
        abilities: [`${rhino.unit}.transport`],
      }),
    },
    model: {
      // Every Intercessor holds GRENADES, so it is the squad's; only the Sergeant holds CHARACTER.
      [intercessorSquad.sergeant]: record('Intercessor Sergeant', {
        unit: squad,
        min: 1,
        max: 1,
        wargear: { [wargear('bolt-pistol')]: 1, [wargear('bolt-rifle')]: 1, [wargear('knives-and-fists')]: 1 },
        keywords: ['GRENADES', 'CHARACTER'],
      }),
      [intercessorSquad.intercessor]: record('Intercessor', {
        unit: squad,
        min: 4,
        max: 9,
        bySize: [
          { size: 5, min: 4, max: 4 },
          { size: 10, min: 9, max: 9 },
        ],
        wargear: { [wargear('bolt-pistol')]: 1, [wargear('bolt-rifle')]: 1, [wargear('knives-and-fists')]: 1 },
        keywords: ['GRENADES'],
      }),
      [`${rhino.unit}.rhino`]: record('Rhino', { unit: rhino.unit, min: 1, max: 1, wargear: {} }),
    },
    'transport-profile': {
      [rhino.unit]: record('Rhino', { unit: rhino.unit, capacity: { loads: [[{ limit: 12, count: 'models', selectors: ['INFANTRY'] }]] } }),
    },
    'unit-profile': {
      [`${squad}.line`]: record('Intercessor Squad', {
        unit: squad,
        movement: 6,
        toughness: 4,
        save: 3,
        wounds: 2,
        leadership: 6,
        objectiveControl: 2,
        invulnerableSave: { roll: 5, against: 'ranged' },
      }),
    },
    // Record IDs sort the Grenade Launcher before the Bolt Rifle; the page prints them by name.
    'weapon-profile': {
      [`${squad}.a`]: record('Grenade Launcher', {
        unit: squad,
        wargear: intercessorSquad.grenadeLauncher,
        ...gun,
        range: 24,
        attacks: 'D3',
        skill: null,
        strength: 9,
        keywords: ['Blast'],
      }),
      [`${squad}.b`]: record('Bolt Rifle', { unit: squad, wargear: wargear('bolt-rifle'), ...gun, keywords: ['Assault', 'Heavy'] }),
    },
  },
  factions: [
    {
      id: spaceMarines.faction,
      detachments: [],
      units: [{ id: rhino.unit, name: 'Rhino', tiers: [{ copies: { from: 1 }, costs: [{ models: 1, points: 75 }] }] }],
    },
  ],
})
const profiled = vsOnlyProfiled({
  ...released,
  vsRoster: {
    ...released.vsRoster!,
    abilities: { records: { byId: {}, bySheet: {} }, names: { [`${rhino.unit}.transport`]: 'Transport' } },
  },
})
// A page reads its lines by the saved datasheet ID, which the release loader joins to its VS Data unit (`vsProfilesIn`).
const loaded = {
  ...profiled,
  vsProfiles: {
    ...profiled.vsProfiles!,
    ...vsProfilesIndex(vsRosterDefinitions(profiled.vsRoster!), legacyUnitIds, null, [], frozenNameIn(VS_ONLY_RULES_VERSION)),
  },
}
// Read in each test, so a mutation run attributes what it reaches to that test.
const page = (entryId: string) => compileCanonicalCatalogue(loaded, {}).datasheets.find((sheet) => sheet.id === entryId)

describe('a datasheet page read from VS Data alone', () => {
  it("prints its VS Data unit's stat and weapon lines, a save against ranged attacks alone in the InSv column", () =>
    expect(
      Object.fromEntries(
        page(intercessorSquad.entryId)!.profiles.map(({ name, type, values }) => [
          name,
          [type, values.map((value) => `${value.name} ${value.value}`).join(', ')],
        ]),
      ),
    ).toEqual({
      'Intercessor Squad': ['Unit', 'M 6", T 4, Sv 3+, W 2, LD 6+, OC 2, InSv 5+ (Ranged)'],
      'Bolt Rifle': ['Ranged Weapons', 'Range 24", A 2, BS 3+, S 4, AP -1, D 1, Keywords Assault, Heavy'],
      'Grenade Launcher': ['Ranged Weapons', 'Range 24", A D3, BS N/A, S 9, AP -1, D 1, Keywords Blast'],
    }))

  it("prints its VS Data unit's keywords and its models', faction keywords marked and those only some models hold apart", () => {
    const sheet = page(intercessorSquad.entryId)
    expect([sheet?.keywords, sheet?.modelKeywords]).toEqual([
      // Every model's keywords print among the sheet's, and those only some models hold are named apart too.
      [
        'Battleline',
        'Character',
        'Explosives',
        'Faction: Adeptus Astartes',
        'Grenades',
        'Imperium',
        'Infantry',
        'Intercessor Squad',
        'Tacticus',
      ],
      [{ models: ['Intercessor Sergeant'], keywords: ['Character'] }],
    ])
  })

  it('tells agents each wargear option with the limit VS Data puts on it', () =>
    expect(page(intercessorSquad.entryId)?.wargearOptions).toContainEqual(
      expect.stringContaining('At most 1 Grenade Launcher for every 5 models'),
    ))

  it('tells agents what a transport carries, and that it prints its Transport rule, from its VS Data unit', () => {
    const read = (entryId: string) => {
      const sheet = page(entryId)
      return [sheet?.transport, sheet?.transportRule]
    }
    expect([read(rhino.entryId), read(intercessorSquad.entryId)]).toEqual([
      ['Carries 12 INFANTRY models.', true],
      [null, false],
    ])
  })
})
