import { describe, expect, it } from 'vitest'
import { profileValues } from './combat.fixtures'
import { combatAtHealth, combatSurvivors, lineSurvivors, validCombatSurvivors } from './combatSurvivors'
import type { CombatCarrier } from './combatLoadout'
import { combatUnitTarget, type CombatMember } from './combatUnit'
import type { Datasheet } from './datasheet'
import { datasheetFixture } from './datasheet.fixtures'
import { modelLineDrafts } from './modelLines'

const squad = [
  { name: 'Sergeant', models: 1, weapons: [{ name: 'Rifle', count: 1 }] },
  { name: 'Troopers', models: 4, weapons: [{ name: 'Rifle', count: 4 }] },
]
const pairOfTroopers = { ...squad[1]!, models: 2, weapons: [{ name: 'Rifle', count: 2 }] }
const withGunner = [...squad, { name: 'Gunner', models: 1, weapons: [{ name: 'Plasma', count: 1 }] }]
const profiledSquad = [
  { ...squad[0]!, modelProfileIds: ['leader'] },
  { ...squad[1]!, modelProfileIds: ['trooper'] },
]

describe('combat survivors', () => {
  const armed: Datasheet = datasheetFixture({
    profiles: [{ id: 'rifle', name: 'Rifle', type: 'Ranged Weapons', count: 5, values: [] }],
  })
  it('projects remaining attacks and health without changing frozen equipment', () => {
    const original = { sheet: armed, models: 5, carriers: squad }
    const live = combatAtHealth(original, { models: 3, startingModels: 5, damage: 1 })
    expect({
      models: live.models,
      startingModels: live.startingModels,
      damage: live.damage,
      rifles: live.sheet.profiles[0]!.count,
      frozen: original.sheet.profiles[0]!.count,
    }).toEqual({ models: 3, startingModels: 5, damage: 1, rifles: 3, frozen: 5 })
  })
  it('refuses to guess which mixed weapons survived', () => {
    expect(
      combatAtHealth({ sheet: armed, models: 6, carriers: withGunner }, { models: 3, startingModels: 6, damage: 0 }).allocationRequired,
    ).toBe(true)
  })
  it('takes the survivors a battle recorded by kind', () => {
    const lines = [
      { name: 'Sergeant', models: 1, alive: 0 },
      { name: 'Troopers', models: 4, alive: 2 },
      { name: 'Gunner', models: 1, alive: 1 },
    ]
    expect(lineSurvivors(withGunner, [], lines)?.map((carrier) => carrier.weapons[0]!.count)).toEqual([0, 2, 1])
  })
  it('finds the surviving carrier of each loadout when both models and weapons print the same names', () => {
    const carriers: CombatCarrier[] = [
      { name: 'Trooper', model: 'trooper-a', loadout: 'a', models: 1, weapons: [{ name: 'Rifle', count: 1, wargear: ['rifle-a'] }] },
      { name: 'Trooper', model: 'trooper-b', loadout: 'b', models: 1, weapons: [{ name: 'Rifle', count: 1, wargear: ['rifle-b'] }] },
      { name: 'Squad', unitWide: true, models: 0, weapons: [{ name: 'Signal', count: 1, wargear: ['signal'] }] },
    ]
    const wargear = [
      { name: 'Rifle', count: 2 },
      { name: 'Signal', count: 1 },
    ]
    const drafts = modelLineDrafts(carriers, wargear)
    expect(drafts.map((draft) => draft.wargear.map(({ records }) => records?.[0]?.id))).toEqual([['rifle-a'], ['rifle-b']])
    const lines = [
      { name: 'Renamed B', loadout: 'b', models: 1, alive: 1 },
      { name: 'Renamed A', loadout: 'a', models: 1, alive: 0 },
    ]
    expect(lineSurvivors(carriers, wargear, lines)?.map(({ weapons }) => weapons[0]?.count)).toEqual([0, 1, 1])
  })
  it('keeps named casualties when a release supplies missing or changed carrier IDs', () => {
    const lines = [
      { name: 'Sergeant', loadout: 'sergeant-v1', models: 1, alive: 0 },
      { name: 'Troopers', loadout: 'troopers-v1', models: 4, alive: 2 },
      { name: 'Gunner', loadout: 'gunner-v1', models: 1, alive: 1 },
    ]
    const rebuilt = withGunner.map((carrier) => ({ ...carrier, loadout: `${carrier.name}-v2` }))
    for (const carriers of [withGunner, rebuilt]) {
      expect(lineSurvivors(carriers, [], lines)?.map((carrier) => carrier.weapons[0]!.count)).toEqual([0, 2, 1])
    }
  })
  describe('a squad whose models differ only by wargear that brings an ability', () => {
    // Five troopers with rifles, one of whom carries a shield that is no weapon and protects its bearer alone. The
    // catalogue gives the bearer a selection of its own, listed first, as it builds Tomb Blades taking Shieldvanes.
    const rifles = (models: number) => [{ name: 'Rifle', count: models, profileIds: ['rifle'] }]
    const troopers: CombatMember = {
      sheet: datasheetFixture({
        keywords: ['Infantry'],
        profiles: [
          {
            id: 'trooper',
            name: 'Trooper',
            type: 'Unit',
            values: profileValues({ T: '4', Sv: '7+', W: '1' }),
          },
          { id: 'rifle', name: 'Rifle', type: 'Ranged Weapons', count: 5, values: [] },
        ],
      }),
      models: 5,
      rules: [{ name: 'Shield', heldBy: 'shield', effects: [{ role: 'defender', phases: ['ranged'], bearerOnly: true, invulnerable: 4 }] }],
      carriers: [
        { name: 'Trooper', models: 1, weapons: rifles(1), abilities: { shield: 1 } },
        { name: 'Trooper', models: 4, weapons: rifles(4) },
      ],
    }
    const wargear = [
      { name: 'Rifle', count: 5 },
      { name: 'Shield', count: 1 },
    ]
    // What stands once the battle's line holding the shield and the other line each lose models.
    const survivorsOf = (carriers: readonly CombatCarrier[], bearersLost: number, othersLost: number) => {
      const [bearers, others] = modelLineDrafts(carriers, wargear)
      return lineSurvivors(carriers, wargear, [
        { name: bearers!.name, models: bearers!.models, alive: bearers!.models - bearersLost },
        { name: others!.name, models: others!.models, alive: others!.models - othersLost },
      ])
    }
    /** The unit's defences once those models are lost. */
    const groupsOf = (unit: CombatMember, bearersLost: number, othersLost: number) => {
      const health = { models: 5 - bearersLost - othersLost, startingModels: 5, damage: 0 }
      return combatUnitTarget(combatAtHealth(unit, health, survivorsOf(unit.carriers, bearersLost, othersLost)), 'ranged').target!.groups
    }
    const shielded = (bearersLost: number, othersLost: number) =>
      groupsOf(troopers, bearersLost, othersLost).map((group) => [group.models, group.invulnerable])
    it("leaves the survivors without a destroyed bearer's protection", () => expect(shielded(1, 0)).toEqual([[4, null]]))
    it('keeps the protection of a bearer still standing', () =>
      expect(shielded(0, 1)).toEqual([
        [1, 4],
        [3, null],
      ]))
    it('fields the lost bearer where the models of its line hold the same abilities', () =>
      expect(
        survivorsOf(
          [
            { name: 'Trooper', models: 1, weapons: rifles(1), abilities: { ward: 1 } },
            { name: 'Trooper', models: 4, weapons: rifles(4), abilities: { ward: 4 } },
          ],
          1,
          0,
        )?.reduce((total, carrier) => total + carrier.models, 0),
      ).toBe(4))
    it('refuses to guess whose bearer fell where more models than carry the piece hold an ability the others lack', () =>
      expect(
        survivorsOf(
          [
            { name: 'Trooper', models: 1, weapons: rifles(1), abilities: { shield: 1 } },
            { name: 'Trooper', models: 1, weapons: rifles(1), abilities: { ward: 1 } },
            { name: 'Trooper', models: 3, weapons: rifles(3) },
          ],
          1,
          0,
        ),
      ).toBeUndefined())
    // The catalogue writes the shield's save into the profile every trooper shares, crediting it to the shield.
    const plated: CombatMember = {
      ...troopers,
      sheet: {
        ...troopers.sheet,
        profiles: troopers.sheet.profiles.map((profile) =>
          profile.type === 'Unit'
            ? {
                ...profile,
                values: profile.values.map((value) =>
                  value.name === 'Sv' ? { name: 'Sv', value: '3+', baseValue: '4+', modifiers: ['Shield'] } : value,
                ),
              }
            : profile,
        ),
      },
      rules: [{ name: 'Shield', heldBy: 'shield', effects: [] }],
    }
    const saves = (bearersLost: number, othersLost: number) =>
      groupsOf(plated, bearersLost, othersLost).map((group) => [group.models, group.save])
    it('saves as printed once the bearer of a piece the profile counts is destroyed', () => {
      expect(saves(1, 0)).toEqual([[4, 4]])
      expect(saves(0, 1)).toEqual([[4, 3]])
    })
    it('keeps the save the profile counts on a loss given only as a count, which says nothing of who fell', () => {
      // The even split keeps the first selection's abilities, so with the shield's listed last it would field no bearer.
      const counted = combatAtHealth({ ...plated, carriers: plated.carriers.toReversed() }, { models: 4, startingModels: 5, damage: 0 })
      expect(counted.sheet.profiles.find((profile) => profile.type === 'Unit')?.values.find((value) => value.name === 'Sv')?.value).toBe(
        '3+',
      )
    })
  })
  it('uses an explicit valid survivor allocation', () => {
    const selected = [squad[0]!, pairOfTroopers]
    expect(
      combatAtHealth({ sheet: armed, models: 5, carriers: squad }, { models: 3, startingModels: 5, damage: 0 }, selected).carriers,
    ).toEqual(selected)
  })
  it('rejects explicit survivors that exceed the recorded casualties', () => {
    expect(
      combatAtHealth({ sheet: armed, models: 5, carriers: squad }, { models: 3, startingModels: 5, damage: 0 }, squad).allocationRequired,
    ).toBe(true)
  })
  const profiled = (wounds: number): Datasheet =>
    datasheetFixture({
      profiles: [2, wounds].map((value, index) => ({
        id: index ? 'trooper' : 'leader',
        name: index ? 'Trooper' : 'Leader',
        type: 'Unit',
        values: profileValues({ T: '4', Sv: '3+', W: String(value) }),
      })),
    })
  it('infers survivors across different identities when their evaluated defences and weapons are identical', () => {
    expect(combatSurvivors(profiledSquad, 3, profiled(2))?.[0]?.models).toBe(3)
  })
  it('does not infer survivors across evaluated mixed defences even when their weapons are identical', () => {
    expect(combatSurvivors(profiledSquad, 3, profiled(3))).toBeNull()
  })
  it('preserves the model profile identity when reducing one uniform group', () => {
    expect(combatSurvivors([{ ...squad[1]!, modelProfileIds: ['trooper'] }], 2)?.[0]?.modelProfileIds).toEqual(['trooper'])
  })
  it('requires allocation when differently profiled models have the same weapons', () => {
    expect(combatSurvivors(profiledSquad, 3)).toBeNull()
  })
  it('preserves authoritative weapon profile links when reducing a uniform squad', () => {
    const carriers = [{ name: 'Troopers', models: 4, weapons: [{ name: 'Equipment label', count: 4, profileIds: ['profile'] }] }]
    expect(combatSurvivors(carriers, 2)).toEqual([
      { name: 'Troopers', models: 2, weapons: [{ name: 'Equipment label', count: 2, profileIds: ['profile'] }] },
    ])
  })
  it.each([0, 1])('accepts an explicit remaining unit-level weapon count of %s without adding models', (count) => {
    const carriers = [...squad, { name: 'Unit equipment', models: 0, unitWide: true, weapons: [{ name: 'Grenade', count: 1 }] }]
    const survivors = [squad[0]!, pairOfTroopers, { ...carriers[2]!, weapons: [{ name: 'Grenade', count }] }]
    expect(validCombatSurvivors(carriers, survivors, 3)).toBe(true)
  })
  it('requires an explicit decision for unit-level equipment after casualties', () => {
    expect(
      combatSurvivors([...squad, { name: 'Unit equipment', models: 0, unitWide: true, weapons: [{ name: 'Grenade', count: 1 }] }], 3),
    ).toBeNull()
  })
  describe('a uniform squad holding unit-level wargear', () => {
    const destroyers = { name: 'Destroyer', models: 3, weapons: [{ name: 'Glaive', count: 3 }] }
    const plasmacyte = { name: 'Destroyers', models: 0, unitWide: true, weapons: [{ name: 'Plasmacyte', count: 1 }] }
    const sheet = (...weapons: string[]): Datasheet =>
      datasheetFixture({
        profiles: weapons.map((name) => ({ id: name, name, type: 'Melee Weapons', count: name === 'Glaive' ? 3 : 1, values: [] })),
      })
    it('reduces its models and keeps wargear that is no weapon, as a Plasmacyte', () => {
      const live = combatAtHealth(
        { sheet: sheet('Glaive'), models: 3, carriers: [destroyers, plasmacyte] },
        { models: 2, startingModels: 3, damage: 0 },
      )
      expect({ allocationRequired: live.allocationRequired, carriers: live.carriers, glaives: live.sheet.profiles[0]!.count }).toEqual({
        allocationRequired: false,
        carriers: [{ ...destroyers, models: 2, weapons: [{ name: 'Glaive', count: 2 }] }, plasmacyte],
        glaives: 2,
      })
    })
    it('requires an explicit decision when that wargear is a weapon', () => {
      const grenade = { ...plasmacyte, weapons: [{ name: 'Grenade', count: 1 }] }
      expect(combatSurvivors([destroyers, grenade], 2, sheet('Glaive', 'Grenade'))).toBeNull()
    })
  })
  it('reduces identical loadouts across differently named models', () => {
    expect(combatSurvivors(squad, 3)).toEqual([{ name: 'Sergeant', models: 3, weapons: [{ name: 'Rifle', count: 3 }] }])
  })
  it('requires allocation when a specialist might have died', () => {
    expect(combatSurvivors([{ ...squad[0]!, weapons: [{ name: 'Fist', count: 1 }] }, squad[1]!], 3)).toBeNull()
  })
  it('requires allocation for split weapons within one model group', () => {
    expect(
      combatSurvivors(
        [
          {
            name: 'Troopers',
            models: 4,
            weapons: [
              { name: 'Rifle', count: 3 },
              { name: 'Cannon', count: 1 },
            ],
          },
        ],
        3,
      ),
    ).toBeNull()
  })
  it('preserves a full strength loadout', () => expect(combatSurvivors(squad, 5)).toEqual(squad))
  it('accepts a chosen surviving sergeant and two troopers', () => {
    expect(validCombatSurvivors(squad, [squad[0]!, pairOfTroopers], 3)).toBe(true)
  })
  const linked = { ...squad[1]!, weapons: [{ name: 'Rifle', count: 4, profileIds: ['rifle'] }] }
  it.each<[string, CombatCarrier[], CombatCarrier[], number]>([
    ['too many models', squad, squad, 3],
    [
      'weapons held by dead models',
      squad,
      [
        { ...squad[0]!, models: 0 },
        { ...squad[1]!, models: 3, weapons: [{ name: 'Rifle', count: 3 }] },
      ],
      3,
    ],
    [
      'mandatory weapons missing from surviving models',
      squad,
      [squad[0]!, { ...pairOfTroopers, weapons: [{ name: 'Rifle', count: 1 }] }],
      3,
    ],
    ['a different defensive profile identity', [profiledSquad[1]!], [{ ...pairOfTroopers, modelProfileIds: ['leader'] }], 2],
    [
      'equipment linked to a different source profile',
      [linked],
      [{ ...pairOfTroopers, weapons: [{ name: 'Rifle', count: 2, profileIds: ['cannon'] }] }],
      2,
    ],
  ])('rejects survivors with %s', (_, carriers, survivors, models) => {
    expect(validCombatSurvivors(carriers, survivors, models)).toBe(false)
  })
})
