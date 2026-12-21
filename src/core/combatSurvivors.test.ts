import { describe, expect, it } from 'vitest'
import { combatAtHealth, combatSurvivors, lineSurvivors, validCombatSurvivors } from './combatSurvivors'
import { combatUnitTarget, type CombatMember } from './combatUnit'
import type { Datasheet } from './datasheet'
import { datasheetFixture } from './datasheet.fixtures'
import { modelLineDrafts } from './modelLines'

const squad = [
  { name: 'Sergeant', models: 1, weapons: [{ name: 'Rifle', count: 1 }] },
  { name: 'Troopers', models: 4, weapons: [{ name: 'Rifle', count: 4 }] },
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
    const carriers = [...squad, { name: 'Gunner', models: 1, weapons: [{ name: 'Plasma', count: 1 }] }]
    expect(combatAtHealth({ sheet: armed, models: 6, carriers }, { models: 3, startingModels: 6, damage: 0 }).allocationRequired).toBe(true)
  })
  it('takes the survivors a battle recorded by kind', () => {
    const carriers = [...squad, { name: 'Gunner', models: 1, weapons: [{ name: 'Plasma', count: 1 }] }]
    const lines = [
      { name: 'Sergeant', models: 1, alive: 0 },
      { name: 'Troopers', models: 4, alive: 2 },
      { name: 'Gunner', models: 1, alive: 1 },
    ]
    expect(lineSurvivors(carriers, [], lines)?.map((carrier) => carrier.weapons[0]!.count)).toEqual([0, 2, 1])
  })
  describe('a squad whose models differ only by wargear that brings an ability', () => {
    // Five troopers with rifles, one of whom carries a shield that is no weapon and protects its bearer alone.
    const troopers: CombatMember = {
      sheet: datasheetFixture({
        keywords: ['Infantry'],
        profiles: [
          {
            id: 'trooper',
            name: 'Trooper',
            type: 'Unit',
            values: Object.entries({ T: '4', Sv: '7+', W: '1' }).map(([name, value]) => ({ name, value })),
          },
          { id: 'rifle', name: 'Rifle', type: 'Ranged Weapons', count: 5, values: [] },
        ],
      }),
      models: 5,
      rules: [{ name: 'Shield', heldBy: 'shield', effects: [{ role: 'defender', phases: ['ranged'], bearerOnly: true, invulnerable: 4 }] }],
      carriers: [{ name: 'Trooper', models: 5, weapons: [{ name: 'Rifle', count: 5, profileIds: ['rifle'] }], abilities: { shield: 1 } }],
    }
    const wargear = [
      { name: 'Rifle', count: 5 },
      { name: 'Shield', count: 1 },
    ]
    // The defender's groups once the battle's line holding the shield and the other line each lose models.
    const shielded = (bearersLost: number, othersLost: number, member = troopers, pieces = wargear) => {
      const [bearers, others] = modelLineDrafts(member.carriers, pieces)
      const survivors = lineSurvivors(member.carriers, pieces, [
        { name: bearers!.name, models: bearers!.models, alive: bearers!.models - bearersLost },
        { name: others!.name, models: others!.models, alive: others!.models - othersLost },
      ])
      const models = 5 - bearersLost - othersLost
      const live = combatAtHealth(member, { models, startingModels: 5, damage: 0 }, survivors)
      return combatUnitTarget(live, 'ranged').target?.groups.map((group) => [group.models, group.invulnerable])
    }
    // A ward that protects only the models holding it, recorded on the carriers apart from the shield.
    const warded = (carriers: CombatMember['carriers']): CombatMember => ({
      ...troopers,
      rules: [
        ...troopers.rules!,
        { name: 'Ward', heldBy: 'ward', effects: [{ role: 'defender', phases: ['ranged'], bearerOnly: true, invulnerable: 5 }] },
      ],
      carriers,
    })
    it("leaves the survivors without a destroyed bearer's protection", () => expect(shielded(1, 0)).toEqual([[4, null]]))
    it('keeps another ability fewer models hold than carry the piece when its bearer falls', () =>
      expect(
        shielded(
          1,
          0,
          warded([
            {
              name: 'Trooper',
              models: 5,
              weapons: [{ name: 'Rifle', count: 5, profileIds: ['rifle'] }],
              abilities: { shield: 1, ward: 2 },
            },
          ]),
        ),
      ).toEqual([
        [2, 5],
        [2, null],
      ]))
    it('fields the lost bearer where the line of bearers spans carriers whose models hold the same abilities', () => {
      const alike = [
        { name: 'Trooper', models: 4, weapons: [{ name: 'Rifle', count: 4, profileIds: ['rifle'] }], abilities: { ward: 4 } },
        { name: 'Trooper', models: 1, weapons: [{ name: 'Rifle', count: 1, profileIds: ['rifle'] }], abilities: { ward: 1 } },
      ]
      const pieces = [
        { name: 'Rifle', count: 5 },
        { name: 'Icon', count: 1 },
      ]
      const [bearers, others] = modelLineDrafts(alike, pieces)
      const survivors = lineSurvivors(alike, pieces, [
        { name: bearers!.name, models: 1, alive: 0 },
        { name: others!.name, models: 4, alive: 4 },
      ])
      expect(survivors?.map((carrier) => [carrier.models, carrier.abilities])).toEqual([
        [4, { ward: 4 }],
        [0, { ward: 1 }],
      ])
    })
    it('refuses to guess whose bearer fell where the line of bearers spans carriers', () => {
      const split = [
        { name: 'Trooper', models: 4, weapons: [{ name: 'Rifle', count: 4, profileIds: ['rifle'] }] },
        { name: 'Trooper', models: 1, weapons: [{ name: 'Rifle', count: 1, profileIds: ['rifle'] }], abilities: { shield: 1 } },
      ]
      const [bearers, others] = modelLineDrafts(split, wargear)
      expect(
        lineSurvivors(split, wargear, [
          { name: bearers!.name, models: 1, alive: 0 },
          { name: others!.name, models: 4, alive: 4 },
        ]),
      ).toBeUndefined()
    })
    it('keeps the protection of a bearer still standing', () =>
      expect(shielded(0, 1)).toEqual([
        [1, 4],
        [3, null],
      ]))
  })
  it('uses an explicit valid survivor allocation', () => {
    const selected = [squad[0]!, { ...squad[1]!, models: 2, weapons: [{ name: 'Rifle', count: 2 }] }]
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
        values: [
          { name: 'T', value: '4' },
          { name: 'Sv', value: '3+' },
          { name: 'W', value: String(value) },
        ],
      })),
    })
  it('infers survivors across different identities when their evaluated defences and weapons are identical', () => {
    expect(
      combatSurvivors(
        [
          { ...squad[0]!, modelProfileIds: ['leader'] },
          { ...squad[1]!, modelProfileIds: ['trooper'] },
        ],
        3,
        profiled(2),
      )?.[0]?.models,
    ).toBe(3)
  })
  it('does not infer survivors across evaluated mixed defences even when their weapons are identical', () => {
    expect(
      combatSurvivors(
        [
          { ...squad[0]!, modelProfileIds: ['leader'] },
          { ...squad[1]!, modelProfileIds: ['trooper'] },
        ],
        3,
        profiled(3),
      ),
    ).toBeNull()
  })
  it('preserves the model profile identity when reducing one uniform group', () => {
    expect(combatSurvivors([{ ...squad[1]!, modelProfileIds: ['trooper'] }], 2)?.[0]?.modelProfileIds).toEqual(['trooper'])
  })
  it('requires allocation when differently profiled models have the same weapons', () => {
    expect(
      combatSurvivors(
        [
          { ...squad[0]!, modelProfileIds: ['leader'] },
          { ...squad[1]!, modelProfileIds: ['trooper'] },
        ],
        3,
      ),
    ).toBeNull()
  })
  it('rejects explicit survivors with a different defensive profile identity', () => {
    expect(
      validCombatSurvivors(
        [{ ...squad[1]!, modelProfileIds: ['trooper'] }],
        [{ ...squad[1]!, models: 2, weapons: [{ name: 'Rifle', count: 2 }], modelProfileIds: ['leader'] }],
        2,
      ),
    ).toBe(false)
  })
  it('preserves authoritative weapon profile links when reducing a uniform squad', () => {
    const carriers = [{ name: 'Troopers', models: 4, weapons: [{ name: 'Equipment label', count: 4, profileIds: ['profile'] }] }]
    expect(combatSurvivors(carriers, 2)).toEqual([
      { name: 'Troopers', models: 2, weapons: [{ name: 'Equipment label', count: 2, profileIds: ['profile'] }] },
    ])
  })
  it.each([0, 1])('accepts an explicit remaining unit-level weapon count of %s without adding models', (count) => {
    const carriers = [...squad, { name: 'Unit equipment', models: 0, unitWide: true, weapons: [{ name: 'Grenade', count: 1 }] }]
    const survivors = [
      squad[0]!,
      { ...squad[1]!, models: 2, weapons: [{ name: 'Rifle', count: 2 }] },
      { ...carriers[2]!, weapons: [{ name: 'Grenade', count }] },
    ]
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
  it('rejects surviving equipment linked to a different source profile', () => {
    const carriers = [{ name: 'Troopers', models: 4, weapons: [{ name: 'Rifle', count: 4, profileIds: ['rifle'] }] }]
    expect(
      validCombatSurvivors(carriers, [{ name: 'Troopers', models: 2, weapons: [{ name: 'Rifle', count: 2, profileIds: ['cannon'] }] }], 2),
    ).toBe(false)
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
    expect(validCombatSurvivors(squad, [squad[0]!, { ...squad[1]!, models: 2, weapons: [{ name: 'Rifle', count: 2 }] }], 3)).toBe(true)
  })
  it('rejects an allocation with too many models', () => expect(validCombatSurvivors(squad, squad, 3)).toBe(false))
  it('rejects weapons held by dead models', () => {
    expect(
      validCombatSurvivors(
        squad,
        [
          { ...squad[0]!, models: 0 },
          { ...squad[1]!, models: 3, weapons: [{ name: 'Rifle', count: 3 }] },
        ],
        3,
      ),
    ).toBe(false)
  })
  it('cannot discard mandatory weapons from surviving models', () => {
    expect(validCombatSurvivors(squad, [squad[0]!, { ...squad[1]!, models: 2, weapons: [{ name: 'Rifle', count: 1 }] }], 3)).toBe(false)
  })
})
