import { describe, expect, it } from 'vitest'
import type { Datasheet } from '../contracts/catalogue'
import type { CombatPhase, DiceExpression } from './combat'
import { combatWeapons } from './combatProfiles'
import {
  activeCombatRules,
  adjustedCharacteristic,
  combatDamageStateSelections,
  combatRuleSelections,
  combatRuleRecord,
  combatRuleChoices,
  combatRuleOptionPicks,
  combatRuleAppliesTo,
  combatRuleRecipient,
  combatRuleDefault,
  combatRuleDefences,
  combatRuleNotCalculated,
  combatRuleOptions,
  combatRuleProfiles,
  combatRuleRoles,
  combatRuleTarget,
  combatTargetAdmits,
  combatRuleWeapons,
  withModelAttacks,
  type ActiveCombatRule,
  type CombatRule,
  type CombatRuleJudge,
  judgedCombatRule,
  woundsRemainingRange,
} from './combatRules'
import { datasheetFixture } from './datasheet.fixtures'

const rule = (description: string, extra: Partial<CombatRule> = {}): CombatRule => ({
  id: 'buff',
  name: 'Buff',
  source: 'Source',
  scope: 'unit',
  description,
  models: 1,
  ...extra,
})
const combatRuleEligible = (description: string, keywords: readonly string[]) => combatTargetAdmits(combatRuleTarget(description), keywords)
const rangedAttack = { role: 'attacker' as const, phases: ['ranged' as const] }

const weapons = (): Datasheet =>
  datasheetFixture({
    keywords: ['Infantry'],
    profiles: [
      {
        id: 'gun',
        name: 'Rifle',
        type: 'Ranged Weapons',
        count: 1,
        values: Object.entries({ A: 'D6', BS: '3+', S: '4', AP: '-1', D: '2', Keywords: '' }).map(([name, value]) => ({ name, value })),
      },
      {
        id: 'blade',
        name: 'Blade',
        type: 'Melee Weapons',
        count: 1,
        values: Object.entries({ A: '3', WS: '3+', S: '4', AP: '-1', D: '2', Keywords: '' }).map(([name, value]) => ({ name, value })),
      },
    ],
  })

describe('combat rule eligibility', () => {
  const target = '**Target:** One **ARMY** unit (excluding **MONSTERS** and **VEHICLES**) from your army.\n\n**Effect:** Attack.'
  it('does not treat one or more attacks as an unrestricted target alternative', () =>
    expect(
      combatRuleEligible('**Target:** One **CULT** unit from your army that was selected as the target of one or more attacks.', [
        'Army',
        'Infantry',
      ]),
    ).toBe(false))
  it('enforces unbold uppercase keyword requirements', () =>
    expect(combatRuleEligible('**Target:** One CULT unit from your army.', ['Army', 'Infantry'])).toBe(false))
  it('enforces unbold uppercase exclusions', () =>
    expect(combatRuleEligible('**Target:** One ARMY unit (excluding MONSTERS and VEHICLES).', ['Army', 'Vehicle'])).toBe(false))
  it('keeps a matching faction infantry unit', () => expect(combatRuleEligible(target, ['Faction: Army', 'Infantry'])).toBe(true))
  it.each(['Monster', 'Vehicle'])('excludes a %s by its printed plural restriction', (keyword) =>
    expect(combatRuleEligible(target, ['Army', keyword])).toBe(false),
  )
  it.each([
    [['Vehicle'], true],
    [['Monster'], true],
    [['Infantry'], false],
  ])('reads a slash between keywords as either one (%s)', (keywords, eligible) =>
    expect(combatRuleEligible('**Target:** That **MONSTER/VEHICLE** unit', keywords)).toBe(eligible),
  )
  it.each([
    ['Faction: Adeptus Astartes', 'Mounted'],
    ['Faction: Adeptus Astartes', 'Infantry'],
  ])('shares the words before a slash with the keyword after it (%s)', (...keywords) =>
    expect(combatRuleEligible('**Target:** That **Adeptus Astartes Infantry/Mounted** unit.', keywords)).toBe(true),
  )
  it.each(['Stormboyz', 'Kommandos', 'Boyz'])('reads every keyword in a slashed list, %s included', (keyword) =>
    expect(combatRuleEligible('**Target:** One friendly **Boyz**/**Kommandos/Stormboyz** unit.', [keyword])).toBe(true),
  )
  it('keeps a whole keyword after a slash, as Tankbustas after Breaka Boyz', () =>
    expect(combatRuleEligible('**Target:** That **Breaka Boyz/Flash Gitz/Tankbustas** unit.', ['Tankbustas'])).toBe(true))
  it('excludes every keyword a slashed exclusion names', () =>
    expect(
      combatRuleEligible('**Target:** One friendly **Adeptus Astartes** unit (excluding **Monster/Vehicle** units).', [
        'Faction: Adeptus Astartes',
        'Vehicle',
      ]),
    ).toBe(false))
  it('excludes a different faction', () => expect(combatRuleEligible(target, ['Other', 'Infantry'])).toBe(false))
  it('accepts either compound keyword target', () =>
    expect(combatRuleEligible('**Target:** One **ARMY INFANTRY** or **ARMY MOUNTED** unit.', ['Army', 'Mounted'])).toBe(true))
  it('requires every keyword in a compound target', () =>
    expect(combatRuleEligible('**Target:** One **ARMY INFANTRY** unit.', ['Army', 'Vehicle'])).toBe(false))
})

describe('judging a rule in its place in a roster', () => {
  const pulse = rule(
    '**Target:** One **CRYPTEK** model from your army.\n\n**Effect:** Until the end of the phase, weapons equipped by friendly **NECRONS** models have the **[IGNORES COVER]** ability.',
    { scope: 'stratagem', phases: ['ranged'] },
  )
  const immortals: CombatRuleJudge = {
    origin: 'listed',
    keywords: ['Necrons', 'Infantry'],
    unitKeywords: ['Necrons', 'Infantry'],
    supportKeywords: [],
  }
  it('keeps a support stratagem off a unit while nothing in the roster can be its source', () =>
    expect(judgedCombatRule(pulse, immortals)).toBeNull())
  it('applies a support stratagem to its eligible recipient once the roster holds its source', () =>
    expect(judgedCombatRule(pulse, { ...immortals, supportKeywords: [{ keywords: ['Necrons', 'Cryptek'] }] })?.scope).toBe('stratagem'))
  it('reads another unit’s aura as reaching this unit nearby', () =>
    expect(
      judgedCombatRule(
        rule(
          'While a friendly **NECRONS** unit is within 6" of this model, each time a model in that unit makes an attack, re-roll a Hit roll of 1.',
        ),
        { ...immortals, origin: 'support' },
      )?.scope,
    ).toBe('nearby'))
  describe('an aura written as what nearby units can do', () => {
    const captain = rule(
      'Friendly NECRONS units (excluding MONSTER/VEHICLE units) within 6" of this model can\n- Re-roll hit rolls of 1\n- Re-roll wound rolls of 1',
    )
    it('reaches another unit nearby', () => expect(judgedCombatRule(captain, { ...immortals, origin: 'support' })?.scope).toBe('nearby'))
    it('needs no range check inside its own attached unit', () =>
      expect(judgedCombatRule(captain, { ...immortals, origin: 'support', attached: true })?.scope).toBe('attached'))
    it('stays off a unit it excludes', () =>
      expect(judgedCombatRule(captain, { ...immortals, keywords: ['Necrons', 'Vehicle'], origin: 'support' })).toBeNull())
  })
  it.each([
    "This unit's melee attacks have +1 A.",
    'This unit has Feel No Pain 4+ against mortal wounds.',
    'Melee attacks that target this unit have -1 to hit rolls.',
    'While a NOBLE model is leading this unit, each time an attack targets this unit, subtract 1 from the Wound roll.',
    'Each time an attack is allocated to a model\u00a0in this unit, subtract 1 from the Damage characteristic of that attack.',
  ])('shares %s across its attached unit', (description) =>
    expect(judgedCombatRule(rule(description), { ...immortals, origin: 'support', attached: true })?.scope).toBe('attached'),
  )
  it('reads an aura from a unit as reaching other units nearby', () =>
    expect(
      judgedCombatRule(
        rule(
          'While a friendly NECRONS unit is within 6" of this unit, models in that unit have the Feel No Pain 5+ ability against Psychic Attacks.',
        ),
        {
          ...immortals,
          origin: 'support',
        },
      )?.scope,
    ).toBe('nearby'))
  it('keeps a one-off charge trigger with the unit that rolls it', () =>
    expect(
      judgedCombatRule(
        rule(
          'Each time this unit ends a Charge move, select one enemy unit within Engagement Range of it and roll one D6 for each model in this unit: for each 4+, that enemy unit suffers 1 mortal wound.',
        ),
        { ...immortals, origin: 'support', attached: true },
      ),
    ).toBeNull())
  it("keeps an enhancement's single-model effect with its bearer", () =>
    expect(judgedCombatRule(rule("The bearer's melee weapons have +1 A."), { ...immortals, origin: 'support', attached: true })).toBeNull())
  describe("a unit's ability written as what its attacks have", () => {
    const slayer = rule("This unit's melee attacks that target a unit with a T greater than this unit's T have +1 to wound rolls.")
    it('reaches the rest of its attached unit', () =>
      expect(judgedCombatRule(slayer, { ...immortals, origin: 'support', attached: true })?.scope).toBe('attached'))
    it('stays with its own unit otherwise', () => expect(judgedCombatRule(slayer, { ...immortals, origin: 'support' })).toBeNull())
  })
  it('leaves out another unit’s ability that reaches no other unit', () =>
    expect(
      judgedCombatRule(rule('Each time this model makes an attack, re-roll a Hit roll of 1.'), { ...immortals, origin: 'support' }),
    ).toBeNull())
  it('leaves out its own ability that selects another unit', () =>
    expect(
      judgedCombatRule(rule('In your Shooting phase, select one other friendly **NECRONS** unit within 6" of this model.'), {
        ...immortals,
        origin: 'own',
      }),
    ).toBeNull())
})

// Combat Doctrines changes no roll; what it gives, [ASSAULT] and Advancing before a charge, acts outside the damage.
it('leaves out of not calculated a rule whose reading changes no roll and shows what it gives, but not one showing nothing', () => {
  const doctrine = (option: string, effects: ActiveCombatRule['effects']) => ({ label: option, option, effects })
  const doctrines = (shown?: ReturnType<typeof doctrine>[]) =>
    rule('', {
      reading: {
        compiled: { choices: [], defaultChoice: 0 },
        ...(shown ? { shown: { choices: shown, defaultChoice: 0 } } : {}),
        legacy: [],
        legacyDefault: 0,
        roles: ['attacker'],
      },
    })
  const devastator = doctrine('Devastator Doctrine', [{ ...rangedAttack, keyword: 'Assault' }])
  expect(combatRuleNotCalculated(doctrines([doctrine('Assault Doctrine', []), devastator]), ['attacker'])).toBe(false)
  // Options VS Data records without what they give, as a weapon's choice of Lethal or Sustained Hits, may change rolls.
  expect(combatRuleNotCalculated(doctrines([doctrine('Lethal Hits', []), doctrine('Sustained Hits 1', [])]), ['attacker'])).toBe(true)
  expect(combatRuleNotCalculated(doctrines(), ['attacker'])).toBe(true)
})

it('applies together the options of which VS Data says a player picks several', () => {
  const blessing = (option: string, keyword: string) => ({ label: option, option, effects: [{ ...rangedAttack, keyword }] })
  const picked = rule('', {
    reading: {
      compiled: { choices: [blessing('Warp Blades', 'Lance'), blessing('Martial Excellence', 'Lethal Hits')], defaultChoice: 0 },
      legacy: [],
      legacyDefault: 0,
      roles: ['attacker'],
      picks: 2,
    },
  })
  expect(combatRuleChoices(picked).at(-1)).toEqual({
    label: 'Warp Blades and Martial Excellence',
    effects: [
      { ...rangedAttack, keyword: 'Lance' },
      { ...rangedAttack, keyword: 'Lethal Hits' },
    ],
  })
})

it('lets the simulator apply more options together than VS Data says a player picks, keeping the number of each pair', () => {
  const blessing = (option: string, keyword: string) => ({ label: option, option, effects: [{ ...rangedAttack, keyword }] })
  const blessings = rule('', {
    reading: {
      compiled: {
        choices: [
          blessing('Martial Excellence', 'Sustained Hits 1'),
          blessing('Warp Blades', 'Lethal Hits'),
          blessing('Decapitating Strikes', 'Devastating Wounds'),
        ],
        defaultChoice: 0,
      },
      legacy: [],
      legacyDefault: 0,
      roles: ['attacker'],
      picks: 2,
    },
  })
  const choices = combatRuleChoices(blessings)
  // A saved simulator link holds a pair by its number, so the pairs keep theirs and all three come after them.
  expect(choices.map(({ label }) => label)).toEqual([
    'Martial Excellence',
    'Warp Blades',
    'Decapitating Strikes',
    'Martial Excellence and Warp Blades',
    'Martial Excellence and Decapitating Strikes',
    'Warp Blades and Decapitating Strikes',
    'Martial Excellence and Warp Blades and Decapitating Strikes',
  ])
  expect(choices.at(-1)!.effects).toEqual([
    { ...rangedAttack, keyword: 'Sustained Hits 1' },
    { ...rangedAttack, keyword: 'Lethal Hits' },
    { ...rangedAttack, keyword: 'Devastating Wounds' },
  ])
  expect(combatRuleOptionPicks(blessings)?.[5 - 1]).toEqual([0, 2])
})

it('orders the combinations it adds by how many options each holds, not by the words in their names', () => {
  const option = (label: string) => ({ label, option: label, effects: [{ ...rangedAttack, keyword: 'Lance' }] })
  const picked = rule('', {
    reading: {
      compiled: { choices: [option('Blood and Fire'), option('Rage'), option('Fury')], defaultChoice: 0 },
      legacy: [],
      legacyDefault: 0,
      roles: ['attacker'],
      picks: 3,
    },
  })
  expect(combatRuleChoices(picked).map(({ label }) => label)).toEqual([
    'Blood and Fire',
    'Rage',
    'Fury',
    'Blood and Fire and Rage',
    'Blood and Fire and Fury',
    'Rage and Fury',
    'Blood and Fire and Rage and Fury',
  ])
})

describe('orders', () => {
  const orders = rule(
    'If your Army Faction is **ARMY**, **OFFICER** with this ability can issue Orders. Only **ARMY** models gain the benefit of an Order issued to their unit.\n\n### TAKE AIM!\nImprove the Ballistic Skill characteristic of ranged weapons equipped by models in this unit by 1.',
  )
  const troops: CombatRuleJudge = {
    origin: 'army',
    keywords: ['Army', 'Infantry'],
    unitKeywords: ['Army', 'Infantry'],
    supportKeywords: [],
  }
  it('reach a unit without an officer from its army rule', () => expect(judgedCombatRule(orders, troops)).not.toBeNull())
  it('reach no unit outside the army rule’s keyword', () =>
    expect(judgedCombatRule(orders, { ...troops, keywords: ['Agents'] })).toBeNull())
  it('leave an officer’s own copy to the army rule', () => expect(judgedCombatRule(orders, { ...troops, origin: 'own' })).toBeNull())
  it('improve the Attacks of Rapid Fire weapons alone', () => {
    const sheet = datasheetFixture({
      profiles: ['Rapid Fire 1', 'Pistol'].map((keywords) => ({
        id: keywords,
        name: keywords,
        type: 'Ranged Weapons',
        count: 1,
        values: Object.entries({ A: '1', BS: '4+', Keywords: keywords }).map(([name, value]) => ({ name, value })),
      })),
    })
    const active = [
      {
        name: 'Order',
        effects: combatRuleChoices(
          rule('Improve the Attacks characteristic of Rapid Fire weapons equipped by models in this unit by 1.'),
        )[0]!.effects,
      },
    ]
    expect(combatRuleProfiles(sheet, active, 'attacker').profiles.map((profile) => profile.values[0]!.value)).toEqual(['2', '1'])
  })
  it.each([
    [5, 4],
    [3, 3],
    [2, 2],
  ])('improve a %i+ Save to %i+ but never past 3+', (save, improved) => {
    const target = { groups: [{ models: 1, toughness: 3, save, invulnerable: null, wounds: 1 }], feelNoPain: null }
    const cover = rule(
      "Improve the Save characteristic of models in this unit by 1 (this cannot improve a model's Save to better than 3+).",
    )
    expect(combatRuleDefences(target, [{ name: 'Order', effects: combatRuleChoices(cover)[0]!.effects }], 'ranged').groups[0]!.save).toBe(
      improved,
    )
  })
})

describe('combat rule effects', () => {
  it('applies an incoming damage replacement to the attacking weapons', () => {
    const defensive = {
      name: 'Protection',
      effects: combatRuleChoices(
        rule('Each time an attack is allocated to this model, change the Damage characteristic of that attack to 1.'),
      )[0]!.effects,
    }
    const sheet = combatRuleProfiles(weapons(), [], 'attacker', [], [defensive])
    expect(combatWeapons(sheet, [], 'ranged')[0]?.weapon?.damage).toEqual({ dice: 0, sides: 6, bonus: 1 })
  })
  it('does not apply a defensive damage replacement when its source is attacking', () => {
    const defensive = {
      name: 'Protection',
      effects: combatRuleChoices(
        rule('Each time an attack is allocated to this model, change the Damage characteristic of that attack to 1.'),
      )[0]!.effects,
    }
    expect(combatWeapons(combatRuleProfiles(weapons(), [defensive], 'attacker'), [], 'ranged')[0]?.weapon?.damage).toEqual({
      dice: 0,
      sides: 6,
      bonus: 2,
    })
  })
  it('adds dice to a weapon’s Damage', () => {
    const active = [
      {
        name: 'Buff',
        effects: [{ ...rangedAttack, characteristic: { kind: 'damage' as const, add: { dice: 1, sides: 3 as const, bonus: 0 } } }],
      },
    ]
    expect(combatWeapons(combatRuleProfiles(weapons(), active, 'attacker'), [], 'ranged')[0]?.weapon?.damage).toEqual({
      dice: 1,
      sides: 3,
      bonus: 2,
    })
  })
  it('halves a weapon’s Damage, rounding up', () => {
    const sheet = weapons()
    sheet.profiles[0]!.values.find((value) => value.name === 'D')!.value = '3'
    const active = [{ name: 'Damaged', effects: [{ ...rangedAttack, characteristic: { kind: 'damage' as const, divide: 2 } }] }]
    expect(combatWeapons(combatRuleProfiles(sheet, active, 'attacker'), [], 'ranged')[0]?.weapon?.damage.bonus).toBe(2)
  })
  it('refuses a weapon whose Attacks dice a rule multiplies', () => {
    const active = [{ name: 'Buff', effects: [{ ...rangedAttack, characteristic: { kind: 'attacks' as const, multiply: 2 } }] }]
    expect(combatWeapons(combatRuleProfiles(weapons(), active, 'attacker'), [], 'ranged')[0]?.weapon).toBeNull()
  })
  it('extends a weapon’s Range', () => {
    const sheet = weapons()
    sheet.profiles[0]!.values.unshift({ name: 'Range', value: '12"' })
    const active = [{ name: 'Buff', effects: [{ ...rangedAttack, characteristic: { kind: 'range' as const, add: 6 } }] }]
    expect(combatWeapons(combatRuleProfiles(sheet, active, 'attacker'), [], 'ranged')[0]?.weapon?.range).toBe(18)
  })
  it('takes away a weapon ability the attacks lose', () => {
    const sheet = weapons()
    sheet.profiles[0]!.values.find((value) => value.name === 'Keywords')!.value = 'Lethal Hits, Heavy'
    const active = [{ name: 'Curse', effects: [{ role: 'defender' as const, phases: ['ranged' as const], lostKeyword: 'Lethal Hits' }] }]
    expect(combatWeapons(combatRuleProfiles(sheet, [], 'attacker', [], active), [], 'ranged')[0]?.weapon?.lethal).toBe(false)
  })
  it('gives a weapon ability only to weapons without another', () => {
    const sheet = weapons()
    sheet.profiles[0]!.values.find((value) => value.name === 'Keywords')!.value = 'Torrent'
    const both: CombatPhase[] = ['ranged', 'melee']
    const active = [{ name: 'Buff', effects: [{ ...rangedAttack, phases: both, keyword: 'Lethal Hits', lacksWeaponKeyword: 'Torrent' }] }]
    expect(
      combatRuleProfiles(sheet, active, 'attacker').profiles.map(
        (profile) => profile.values.find((value) => value.name === 'Keywords')!.value,
      ),
    ).toEqual(['Torrent', 'Lethal Hits'])
  })
  it('re-rolls the hits of only the weapons a rule names by their ability', () => {
    const sheet = weapons()
    sheet.profiles[0]!.values.find((value) => value.name === 'Keywords')!.value = 'Assault'
    const carried = [{ weapon: combatWeapons(sheet, [], 'ranged')[0]!.weapon, count: 1, profile: sheet.profiles[0]! }]
    const active = [
      { name: 'Racks', effects: [{ ...rangedAttack, requiresWeaponKeyword: 'Assault', options: { hitReroll: 'failed' as const } }] },
    ]
    expect(combatRuleWeapons(sheet, carried, active, 'attacker', 'ranged', [])[0]?.hitReroll).toBe('failed')
  })
  it('sets a model’s Wounds before adding to them', () => {
    const target = { groups: [{ models: 1, toughness: 6, save: 3, invulnerable: null, wounds: 3 }], feelNoPain: null }
    const shield = { role: 'defender' as const, phases: ['ranged' as const], unitStat: { kind: 'wounds' as const, set: 4 }, wounds: 1 }
    expect(combatRuleDefences(target, [{ name: 'Shield', effects: [shield] }], 'ranged').groups[0]!.wounds).toBe(5)
  })
  it('sets a model’s Save even when it is worse, before improving it', () => {
    const target = { groups: [{ models: 1, toughness: 4, save: 3, invulnerable: null, wounds: 3 }], feelNoPain: null }
    const set = { role: 'defender' as const, phases: ['ranged' as const], save: 5 }
    const improve = { role: 'defender' as const, phases: ['ranged' as const], improveSave: { by: 1, best: 3 } }
    expect(combatRuleDefences(target, [{ name: 'Augmentations', effects: [set] }], 'ranged').groups[0]!.save).toBe(5)
    expect(combatRuleDefences(target, [{ name: 'Augmentations', effects: [set, improve] }], 'ranged').groups[0]!.save).toBe(4)
  })
  it('re-rolls the saving throws a rule lets the defender re-roll', () => {
    const target = { groups: [{ models: 1, toughness: 6, save: 3, invulnerable: null, wounds: 3 }], feelNoPain: null }
    const ward = { role: 'defender' as const, phases: ['ranged' as const], saveReroll: 'ones' as const }
    expect(combatRuleDefences(target, [{ name: 'Ward', effects: [ward] }], 'ranged').saveReroll).toBe('ones')
  })
  it('retains feel no pain when the toughness bonus is already projected', () => {
    expect(
      combatRuleChoices(
        rule("Add 1 to the bearer's Toughness characteristic and the bearer has the Feel No Pain 5+ ability.", {
          appliedDefences: ['toughness'],
        }),
      )[0]?.effects,
    ).toEqual([{ role: 'defender', phases: ['ranged', 'melee'], feelNoPain: 5 }])
  })
  it('keeps random Sustained Hits when a weaker fixed grant is added', () => {
    const sheet = weapons()
    sheet.profiles[0]!.values.find((value) => value.name === 'Keywords')!.value = 'Sustained Hits D3'
    const active = [
      {
        name: 'Buff',
        effects: combatRuleChoices(rule('Ranged weapons equipped by models in this unit have the [SUSTAINED HITS 1] ability.'))[0]!.effects,
      },
    ]
    expect(combatWeapons(combatRuleProfiles(sheet, active, 'attacker'), [], 'ranged')[0]?.weapon?.sustained).toEqual({
      dice: 1,
      sides: 3,
      bonus: 0,
    })
  })
  it.each(['ranged', 'melee'] as const)(
    'applies enemy Toughness and armour penalties without changing invulnerable saves in %s',
    (phase) => {
      const target = { groups: [{ models: 5, toughness: 4, save: 3, invulnerable: 4, wounds: 2 }], feelNoPain: null }
      const aura = {
        name: 'Infection',
        effects: [
          { role: 'attacker' as const, phases: ['ranged', 'melee'] as const, targetToughness: -1 },
          { role: 'attacker' as const, phases: ['ranged', 'melee'] as const, targetSaveModifier: 1 },
        ].map((effect) => ({ ...effect, phases: [...effect.phases] })),
      }
      expect(combatRuleDefences(target, [], phase, [aura, aura]).groups[0]).toMatchObject({ toughness: 3, save: 4, invulnerable: 4 })
    },
  )
  it('does not apply a defending aura to its own Toughness or armour', () => {
    const target = { groups: [{ models: 5, toughness: 4, save: 3, invulnerable: null, wounds: 2 }], feelNoPain: null }
    expect(
      combatRuleDefences(
        target,
        [{ name: 'Infection', effects: [{ role: 'attacker', phases: ['ranged', 'melee'], targetToughness: -1, targetSaveModifier: 1 }] }],
        'ranged',
      ).groups[0],
    ).toMatchObject({ toughness: 4, save: 3 })
  })
  it('combines opposing Toughness changes before applying characteristic limits', () => {
    const target = { groups: [{ models: 1, toughness: 1, save: 7, invulnerable: null, wounds: 1 }], feelNoPain: null }
    expect(
      combatRuleDefences(target, [{ name: 'Defence', effects: [{ role: 'defender', phases: ['melee'], toughness: 1 }] }], 'melee', [
        { name: 'Infection', effects: [{ role: 'attacker', phases: ['melee'], targetToughness: -1, targetSaveModifier: 1 }] },
      ]).groups[0],
    ).toMatchObject({ toughness: 1, save: 7 })
  })
  it('keeps enemy characteristic penalties within their phase', () => {
    const target = { groups: [{ models: 1, toughness: 4, save: 3, invulnerable: null, wounds: 1 }], feelNoPain: null }
    expect(
      combatRuleDefences(target, [], 'ranged', [
        { name: 'Infection', effects: [{ role: 'attacker', phases: ['melee'], targetToughness: -1, targetSaveModifier: 1 }] },
      ]).groups[0],
    ).toMatchObject({ toughness: 4, save: 3 })
  })
  it('carries a not-stronger wound condition only onto melee weapons', () => {
    const sheet = weapons()
    const active = [
      {
        name: 'Challenge',
        effects: combatRuleChoices(
          rule(
            'Each time a model in this unit makes a melee attack, if the Strength characteristic of that attack is less than or equal to the Toughness characteristic of the target, add 1 to the Wound roll.',
          ),
        )[0]!.effects,
      },
    ]
    expect(
      (['ranged', 'melee'] as const).map(
        (phase) =>
          combatRuleWeapons(
            sheet,
            combatWeapons(sheet, [], phase).map((entry) => ({ ...entry, count: 1 })),
            active,
            'attacker',
            phase,
            [],
          )[0]?.notStrongerWoundModifier,
      ),
    ).toEqual([undefined, 1])
  })
  const weaponReplacement =
    'Once per battle, when this model is selected to shoot, it can use this ability. If it does, until the end of the phase, its Rifle weapon has a Damage characteristic of 3 and the [ANTI-INFANTRY 5+] and [DEVASTATING WOUNDS] abilities.'
  const existingAbilityUpgrade =
    'Until the end of the phase, ranged weapons equipped by models in your unit have the [SUSTAINED HITS 1] ability while targeting an enemy unit within 12". If such a weapon already has that ability, until the end of the phase, each time an attack is made with that weapon, an unmodified Hit roll of 5+ scores a Critical Hit.'
  it.each(['Infantry', 'Vehicle'])('applies a named weapon replacement with target-specific Anti against %s', (target) => {
    const sheet = weapons()
    sheet.profiles[0]!.name = 'The Rifle'
    sheet.profiles.push({ ...sheet.profiles[0]!, id: 'other', name: 'Sidearm' })
    const active = [{ name: 'Buff', effects: combatRuleChoices(rule(weaponReplacement))[0]!.effects }]
    const projected = combatRuleProfiles(sheet, active, 'attacker', [target])
    expect(
      combatWeapons(projected, [target], 'ranged').map(({ weapon }) => ({
        damage: weapon?.damage.bonus,
        devastating: weapon?.devastating,
        criticalWound: weapon?.criticalWound,
      })),
    ).toEqual([
      { damage: 3, devastating: true, criticalWound: target === 'Infantry' ? 5 : 6 },
      { damage: 2, devastating: false, criticalWound: 6 },
    ])
  })
  it.each([false, true])('sets random damage before additive modifiers regardless of effect order (%s)', (reverse) => {
    const sheet = weapons()
    sheet.profiles[0]!.values.find((value) => value.name === 'D')!.value = 'D6'
    const buffs = [
      { name: 'Replacement', effects: combatRuleChoices(rule(weaponReplacement))[0]!.effects },
      {
        name: 'Bonus',
        effects: combatRuleChoices(rule('Add 1 to the Damage characteristic of ranged weapons equipped by this model.'))[0]!.effects,
      },
    ]
    if (reverse) buffs.reverse()
    expect(combatWeapons(combatRuleProfiles(sheet, buffs, 'attacker'), [], 'ranged')[0]?.weapon?.damage).toEqual({
      dice: 0,
      sides: 6,
      bonus: 4,
    })
  })
  it('checks existing abilities for each weapon before the same rule grants Sustained Hits', () => {
    const sheet = weapons()
    sheet.profiles.push({
      ...sheet.profiles[0]!,
      id: 'sustained',
      name: 'Burst rifle',
      values: sheet.profiles[0]!.values.map((value) => (value.name === 'Keywords' ? { ...value, value: 'Sustained Hits 1' } : value)),
    })
    const active = [{ name: 'Buff', effects: combatRuleChoices(rule(existingAbilityUpgrade, { scope: 'stratagem' }))[0]!.effects }]
    const used = combatWeapons(combatRuleProfiles(sheet, active, 'attacker'), [], 'ranged').map((entry) => ({ ...entry, count: 1 }))
    expect(
      combatRuleWeapons(sheet, used, active, 'attacker', 'ranged', []).map((weapon) => ({
        sustained: weapon.sustained,
        criticalHit: weapon.criticalHit ?? 6,
      })),
    ).toEqual([
      { sustained: 1, criticalHit: 6 },
      { sustained: 1, criticalHit: 5 },
    ])
  })
  it('counts a stronger Sustained Hits grant from a separate active source', () => {
    const sheet = weapons()
    const active = [
      { name: 'Buff', effects: combatRuleChoices(rule(existingAbilityUpgrade, { scope: 'stratagem' }))[0]!.effects },
      {
        name: 'Aura',
        effects: combatRuleChoices(rule('Ranged weapons equipped by models in this unit have the [SUSTAINED HITS 2] ability.'))[0]!.effects,
      },
    ]
    const used = combatWeapons(combatRuleProfiles(sheet, active, 'attacker'), [], 'ranged').map((entry) => ({ ...entry, count: 1 }))
    expect(combatRuleWeapons(sheet, used, active, 'attacker', 'ranged', [])[0]).toMatchObject({ sustained: 2, criticalHit: 5 })
  })
  it('does not apply a ranged existing-ability upgrade in melee', () => {
    const sheet = weapons()
    const active = [{ name: 'Buff', effects: combatRuleChoices(rule(existingAbilityUpgrade, { scope: 'stratagem' }))[0]!.effects }]
    const used = combatWeapons(combatRuleProfiles(sheet, active, 'attacker'), [], 'melee').map((entry) => ({ ...entry, count: 1 }))
    expect(combatRuleWeapons(sheet, used, active, 'attacker', 'melee', [])[0]).toMatchObject({ sustained: 0 })
    expect(combatRuleWeapons(sheet, used, active, 'attacker', 'melee', [])[0]?.criticalHit).toBeUndefined()
  })
  it('does not mistake the opposing aura for an already applied friendly aura with the same name', () => {
    const buff = rule(
      'While a friendly ARMY unit is within 3" of this model, each time a model in that unit makes an attack, improve the Armour Penetration characteristic of that attack by 1, and each time an attack targets that unit, worsen the Armour Penetration characteristic of that attack by 1.',
    )
    const active = { name: 'Buff', effects: combatRuleChoices(buff)[0]!.effects }
    const sheet = weapons()
    const original = sheet.profiles[0]!.values.find((value) => value.name === 'AP')!
    Object.assign(original, { value: '-2', baseValue: '-1', modifiers: ['Buff'] })
    expect(combatWeapons(combatRuleProfiles(sheet, [active], 'attacker', [], [active]), [], 'ranged')[0]?.weapon?.ap).toBe(-1)
  })
  it('does not reapply a detachment rule the catalogue credits to an enhancement', () => {
    const effects = combatRuleChoices(rule('Add 2 to the Strength characteristic of weapons equipped by models in this unit.'))[0]!.effects
    const sheet = weapons()
    Object.assign(
      sheet.profiles[1]!.values.find((value) => value.name === 'S')!,
      { value: '6', baseValue: '4', modifiers: ['Murdermind'] },
    )
    const active = { name: 'Cold Fervour', appliedAs: ['Cursed Legion', 'Murdermind'], effects }
    expect(combatWeapons(combatRuleProfiles(sheet, [active], 'attacker'), [], 'melee')[0]?.weapon?.strength).toBe(6)
  })
  describe("a change the catalogue credits to the unit's name", () => {
    const own = (name: string, text: string) => ({
      name,
      source: 'Unit',
      own: true as const,
      effects: combatRuleChoices(rule(text))[0]!.effects,
    })
    const credited = (name: string, value: string, baseValue: string) => {
      const sheet = weapons()
      Object.assign(
        sheet.profiles[1]!.values.find((characteristic) => characteristic.name === name)!,
        {
          value,
          baseValue,
          modifiers: ['Unit'],
        },
      )
      return sheet
    }
    const melee = (sheet: Datasheet, rules: ActiveCombatRule[]) =>
      combatWeapons(combatRuleProfiles(sheet, rules, 'attacker'), [], 'melee')[0]?.weapon

    it("does not reapply the unit's own rule", () =>
      expect(
        melee(credited('AP', '-2', '-1'), [
          own('Aura', 'Improve the Armour Penetration characteristic of melee weapons equipped by models in this unit by 1.'),
        ])?.ap,
      ).toBe(-2))
    it('still applies a namesake unit’s rule that is not the unit’s own', () => {
      const { own: _own, ...nearby } = own(
        'Aura',
        'Improve the Armour Penetration characteristic of melee weapons equipped by models in this unit by 1.',
      )
      expect(melee(credited('AP', '-2', '-1'), [nearby])?.ap).toBe(-3)
    })
    it('still applies a second ability beyond the printed change', () =>
      expect(
        melee(credited('S', '5', '4'), [
          own('First', 'Add 1 to the Strength characteristic of melee weapons equipped by models in this unit.'),
          own('Second', 'Add 1 to the Strength characteristic of melee weapons equipped by models in this unit.'),
        ])?.strength,
      ).toBe(6))
    it('still grants a keyword whose kind the weapon printed before the change', () =>
      expect(
        melee(credited('Keywords', 'Sustained Hits 1, Assault', 'Sustained Hits 1'), [
          own('Fury', 'Melee weapons equipped by models in this unit have the [SUSTAINED HITS 2] ability.'),
        ])?.sustained,
      ).toBe(2))
    it('still grants a stronger numbered keyword than the one the change added', () =>
      expect(
        melee(credited('Keywords', 'Sustained Hits 1', ''), [
          own('Fury', 'Melee weapons equipped by models in this unit have the [SUSTAINED HITS 2] ability.'),
        ])?.sustained,
      ).toBe(2))
    it('leaves the share of a rule credited by its own name out of what the unit spends', () => {
      const sheet = credited('S', '6', '4')
      sheet.profiles[1]!.values.find((value) => value.name === 'S')!.modifiers = ['Unit', 'Named']
      const add = 'Add 1 to the Strength characteristic of melee weapons equipped by models in this unit.'
      const named = { name: 'Named', effects: combatRuleChoices(rule(add))[0]!.effects }
      expect(melee(sheet, [own('First', add), own('Second', add), named])?.strength).toBe(7)
      expect(melee(sheet, [own('First', add), own('Second', add)])?.strength).toBe(7)
    })
    it('still grants a keyword for any target beside one the change limited to some', () => {
      const sheet = credited('Keywords', 'Sustained Hits 1: non-Vehicle', '')
      const fury = own('Fury', 'Melee weapons equipped by models in this unit have the [SUSTAINED HITS 2] ability.')
      const granted = combatRuleProfiles(sheet, [fury], 'attacker', ['Vehicle'])
      expect(granted.profiles[1]!.values.find((value) => value.name === 'Keywords')?.value).toBe('SUSTAINED HITS 2')
      expect(combatWeapons(granted, ['Infantry'], 'melee')[0]?.weapon?.sustained).toBe(2)
    })
    it("counts a leader's leading ability as its own once it reaches the unit it leads", () => {
      const leading = judgedCombatRule(
        rule('While this model is leading a unit, weapons equipped by models in that unit have the [LETHAL HITS] ability.'),
        { origin: 'own', attached: true, keywords: [], unitKeywords: [], supportKeywords: [] },
      )
      expect(leading?.scope).toBe('attached')
      expect(activeCombatRules([leading!], {})[0]?.own).toBe(true)
    })
  })
  it('does not reapply a rule the catalogue credits under another case', () => {
    const effects = combatRuleChoices(rule('Add 2 to the Strength characteristic of weapons equipped by models in this unit.'))[0]!.effects
    const sheet = weapons()
    Object.assign(
      sheet.profiles[1]!.values.find((value) => value.name === 'S')!,
      { value: '6', baseValue: '4', modifiers: ['Relic shield'] },
    )
    const active = { name: 'Relic Shield', effects }
    expect(combatWeapons(combatRuleProfiles(sheet, [active], 'attacker'), [], 'melee')[0]?.weapon?.strength).toBe(6)
  })
  it('sums opposing modifiers before clamping the final skill', () => {
    const attack = {
      name: 'Boost',
      effects: combatRuleChoices(
        rule('Improve the Ballistic Skill characteristic of ranged weapons equipped by models in this unit by 3.'),
      )[0]!.effects,
    }
    const defence = {
      name: 'Penalty',
      effects: combatRuleChoices(
        rule('Each time a ranged attack targets this unit, worsen the Ballistic Skill characteristic of that attack by 1.'),
      )[0]!.effects,
    }
    expect(combatWeapons(combatRuleProfiles(weapons(), [attack], 'attacker', [], [defence]), [], 'ranged')[0]?.weapon?.skill).toBe(2)
  })
  it('uses the stronger AP improvement when an effect cannot stack', () => {
    const effects = combatRuleChoices(
      rule(
        'Improve the Armour Penetration characteristic of melee weapons equipped by models in this unit by 1 (this is not cumulative with any other modifiers that improve Armour Penetration).',
      ),
    )[0]!.effects
    const other = combatRuleChoices(
      rule('Improve the Armour Penetration characteristic of melee weapons equipped by models in this unit by 2.'),
    )[0]!.effects
    expect(
      combatWeapons(
        combatRuleProfiles(
          weapons(),
          [
            { name: 'Exclusive', effects },
            { name: 'Normal', effects: other },
          ],
          'attacker',
        ),
        [],
        'melee',
      )[0]?.weapon?.ap,
    ).toBe(-3)
  })
  it('does not stack an exclusive AP bonus with an already projected improvement', () => {
    const sheet = weapons()
    Object.assign(
      sheet.profiles[1]!.values.find((value) => value.name === 'AP')!,
      { value: '-2', baseValue: '-1', modifiers: ['Other'] },
    )
    const effects = combatRuleChoices(
      rule(
        'Improve the Armour Penetration characteristic of melee weapons equipped by models in this unit by 1 (this is not cumulative with any other modifiers that improve Armour Penetration).',
      ),
    )[0]!.effects
    expect(combatWeapons(combatRuleProfiles(sheet, [{ name: 'Exclusive', effects }], 'attacker'), [], 'melee')[0]?.weapon?.ap).toBe(-2)
  })
  it('keeps target-specific and weapon-specific wound bonuses off other attacks', () => {
    const sheet = weapons()
    const effects = combatRuleChoices(
      rule('Each time this model makes a ranged attack with its Rifle that targets a VEHICLE unit, add 1 to the Wound roll.'),
    )[0]!.effects
    const used = combatWeapons(sheet, [], 'ranged').map((profile) => ({ ...profile, count: 1 }))
    expect(
      combatRuleWeapons(weapons(), used, [{ name: 'Buff', effects }], 'attacker', 'ranged', ['Infantry'])[0]?.woundModifier,
    ).toBeUndefined()
  })
  it('applies a target-specific wound bonus to the matching named weapon', () => {
    const effects = combatRuleChoices(
      rule('Each time this model makes a ranged attack with its Rifle that targets a VEHICLE unit, add 1 to the Wound roll.'),
    )[0]!.effects
    const used = combatWeapons(weapons(), [], 'ranged').map((profile) => ({ ...profile, count: 1 }))
    expect(combatRuleWeapons(weapons(), used, [{ name: 'Buff', effects }], 'attacker', 'ranged', ['Vehicle'])[0]?.woundModifier).toBe(1)
  })
  const leadership = 'While this model is leading a unit, weapons equipped by models in that unit have the [LETHAL HITS] ability.'
  it('starts a supported attached leader effect active', () => expect(combatRuleDefault(rule(leadership, { scope: 'attached' }))).toBe(1))
  it('does not assume an unattached leader is leading', () => expect(combatRuleDefault(rule(leadership, { scope: 'unit' }))).toBe(0))
  it('does not assume a nearby unit is in range', () => expect(combatRuleDefault(rule(leadership, { scope: 'nearby' }))).toBe(0))
  it('starts single-model passive damage reduction active', () =>
    expect(
      combatRuleDefault(
        rule('Each time an attack is allocated to this model, subtract 1 from the Damage characteristic of that attack.', {
          scope: 'unit',
          models: 1,
        }),
      ),
    ).toBe(1))
  it('cannot activate unsupported extra clauses by default', () =>
    expect(combatRuleDefault(rule(`${leadership} Add D3 mortal wounds as well.`, { scope: 'attached' }))).toBe(0))
  const grant = 'Until the end of the phase, ranged weapons equipped by models in your unit have the **[IGNORES COVER]** ability.'
  it('separates a conditional bonus from the base effect', () => {
    const choices = combatRuleChoices(
      rule(
        `${grant} If your unit is under the effects of the Siege Doctrine, until the end of the phase, improve the Armour Penetration characteristic of such weapons by 1 as well.`,
      ),
    )
    expect(choices.map((choice) => choice.effects)).toEqual([
      [{ role: 'attacker', phases: ['ranged'], keyword: 'IGNORES COVER' }],
      [
        { role: 'attacker', phases: ['ranged'], keyword: 'IGNORES COVER' },
        { role: 'attacker', phases: ['ranged'], characteristic: { kind: 'armour-penetration', add: -1 } },
      ],
    ])
  })
  it('refuses a partly understood compound effect', () =>
    expect(combatRuleChoices(rule(`${grant} In addition, each critical hit inflicts D3 mortal wounds.`))).toEqual([]))
  it('does not reapply an effect already in the evaluated profile', () =>
    expect(combatRuleChoices(rule(grant, { included: true }))).toEqual([]))
  it('keeps bearer-only defences off a multi-model unit', () =>
    expect(
      combatRuleChoices(
        rule('Each time an attack is allocated to this model, subtract 1 from the Damage characteristic of that attack.', { models: 5 }),
      ),
    ).toEqual([]))
  it('retains the phase of a defensive hit modifier', () =>
    expect(
      combatRuleChoices(
        rule('Until the end of the phase, each time an attack targets your unit, subtract 1 from the Hit roll.', { phases: ['melee'] }),
      )[0]?.effects,
    ).toEqual([{ role: 'defender', phases: ['melee'], options: { hitModifier: -1 } }]))
  it('recognizes a nearby unit reroll while preserving its explicit scope', () =>
    expect(
      combatRuleChoices(
        rule(
          'While a friendly ARMY unit is within 6" of this model, each time a model in that unit makes a ranged attack, you can re-roll a Hit roll of 1.',
          { scope: 'nearby' },
        ),
      )[0]?.effects,
    ).toEqual([{ role: 'attacker', phases: ['ranged'], options: { hitReroll: 'ones' } }]))
  it('feeds granted keywords through the existing weapon parser', () => {
    const effects = combatRuleChoices(rule(grant))[0]!.effects
    expect(
      combatWeapons(combatRuleProfiles(weapons(), [{ name: 'Buff', effects }], 'attacker'), [], 'ranged')[0]?.weapon?.ignoresCover,
    ).toBe(true)
  })
  it('does not apply a shooting grant in melee', () => {
    const effects = combatRuleChoices(rule(grant))[0]!.effects
    expect(
      combatWeapons(combatRuleProfiles(weapons(), [{ name: 'Buff', effects }], 'attacker'), [], 'melee')[0]?.weapon?.ignoresCover,
    ).toBe(false)
  })
  it('does not duplicate a keyword the weapon already has', () => {
    const buffs = [{ name: 'Buff', effects: combatRuleChoices(rule(grant))[0]!.effects }]
    const once = combatRuleProfiles(weapons(), buffs, 'attacker')
    expect(combatWeapons(combatRuleProfiles(once, buffs, 'attacker'), [], 'ranged')[0]?.error).toBeNull()
  })
  it('modifies dice attacks without replacing them with a fixed count', () => {
    const modified = combatRuleProfiles(
      weapons(),
      [{ name: 'Extra attacks', effects: [{ role: 'attacker', phases: ['ranged'], characteristic: { kind: 'attacks', add: 2 } }] }],
      'attacker',
    )
    expect(combatWeapons(modified, [], 'ranged')[0]?.weapon?.attacks).toEqual({ dice: 1, sides: 6, bonus: 2 })
  })
  it('does not apply another named weapon’s bonus', () => {
    const modified = combatRuleProfiles(
      weapons(),
      [
        {
          name: 'Extra attacks',
          effects: [{ role: 'attacker', phases: ['ranged'], weapon: 'Other gun', characteristic: { kind: 'attacks', add: 2 } }],
        },
      ],
      'attacker',
    )
    expect(combatWeapons(modified, [], 'ranged')[0]?.weapon?.attacks.bonus).toBe(0)
  })
  it('applies defensive armour penetration only to the opponent’s attacks', () => {
    const effects = combatRuleChoices(
      rule(
        'Until the attacking unit has finished making its attacks, each time an attack targets your unit, worsen the Armour Penetration characteristic of that attack by 1.',
      ),
    )[0]!.effects
    expect(combatWeapons(combatRuleProfiles(weapons(), [{ name: 'Armour', effects }], 'defender'), [], 'ranged')[0]?.weapon?.ap).toBe(0)
  })
  it('combines independent modifiers before the combat engine caps them', () =>
    expect(
      combatRuleOptions(
        [
          { name: 'First', effects: [{ role: 'attacker', phases: ['ranged'], options: { hitModifier: 1 } }] },
          { name: 'Second', effects: [{ role: 'attacker', phases: ['ranged'], options: { hitModifier: 1 } }] },
        ],
        'attacker',
        'ranged',
      ).hitModifier,
    ).toBe(2))
  const coverRule = (name: string, ability?: string) => ({
    name,
    effects: [{ role: 'defender' as const, phases: ['ranged' as const], options: { cover: true }, ...(ability ? { ability } : {}) }],
  })
  it.each([
    ['the Stealth ability', coverRule('Stealth'), true],
    ['a rule that gives Stealth', coverRule('Shrouded', 'Stealth'), true],
    ['any other cover', coverRule('Smoke'), undefined],
  ])('marks cover from %s as Stealth, which [Ignores Cover] leaves in place', (_, defence, stealth) => {
    const options = combatRuleOptions([defence], 'defender', 'ranged')
    expect(options.cover).toBe(true)
    expect(options.stealth).toBe(stealth)
  })
  describe('single-die re-rolls limited to some targets', () => {
    const optics = [
      {
        name: 'Optics',
        effects: [
          {
            role: 'attacker' as const,
            phases: ['ranged' as const],
            targetKeywords: ['Vehicle'],
            options: { singleRerolls: ['damage' as const] },
          },
        ],
      },
    ]
    it('applies them against a target with the keyword', () =>
      expect(combatRuleOptions(optics, 'attacker', 'ranged', ['Vehicle']).singleRerolls).toEqual(['damage']))
    it('leaves them out against any other target', () =>
      expect(combatRuleOptions(optics, 'attacker', 'ranged', ['Infantry']).singleRerolls).toBeUndefined())
  })
  describe('a defender’s roll change against some attackers alone', () => {
    const wardings = [
      {
        name: 'Wardings',
        effects: [{ role: 'defender' as const, phases: ['ranged' as const], attackerKeywords: ['DAEMON'], options: { hitModifier: -1 } }],
      },
    ]
    it('applies it against an attacker with the keyword', () =>
      expect(combatRuleOptions(wardings, 'defender', 'ranged', ['Daemon']).hitModifier).toBe(-1))
    it('leaves it out against any other attacker', () =>
      expect(combatRuleOptions(wardings, 'defender', 'ranged', ['Infantry']).hitModifier).toBeUndefined())
  })
  it('stacks damage reduction from distinct rules', () => {
    const effects = [{ role: 'defender' as const, phases: ['ranged' as const], damageReduction: 1 }]
    expect(
      combatRuleDefences(
        { groups: [{ models: 1, toughness: 4, save: 3, wounds: 5, invulnerable: null }], feelNoPain: null },
        [
          { name: 'First', effects },
          { name: 'Second', effects },
        ],
        'ranged',
      ).damageReduction,
    ).toBe(2)
  })
  it('preserves beneficial modifiers separately for Psychic attacks', () => {
    expect(
      combatRuleOptions(
        [
          { name: 'Bonus', effects: [{ role: 'attacker', phases: ['ranged'], options: { hitModifier: 1 } }] },
          { name: 'Penalty', effects: [{ role: 'attacker', phases: ['ranged'], options: { hitModifier: -1 } }] },
        ],
        'attacker',
        'ranged',
      ),
    ).toMatchObject({ hitModifier: 0, psychicHitModifier: 1 })
  })
  it('keeps the best damage prevention instead of stacking copies', () =>
    expect(
      combatRuleDefences(
        { groups: [{ models: 1, toughness: 4, save: 3, wounds: 5, invulnerable: null }], feelNoPain: 4 },
        [
          {
            name: 'Guard',
            effects: [
              { role: 'defender', phases: ['ranged'], feelNoPain: 5, damageReduction: 1 },
              { role: 'defender', phases: ['ranged'], damageReduction: 1 },
            ],
          },
        ],
        'ranged',
      ),
    ).toMatchObject({ feelNoPain: 4, damageReduction: 1 }))
})

describe('conditional support auras', () => {
  const description =
    'While a friendly ^^**ARMY^^** unit (excluding ^^**MONSTER**^^ and ^^**TITANIC^^** units) is within 6” of this model, each time a model in that unit makes an attack, if that model has the ^^**CULT^^** keyword or that enemy unit is the closest eligible target, that attack has the [SUSTAINED HITS 1] ability.'
  const aura = (keywords: string[]) => rule(description, { scope: 'nearby', keywords })
  it('keeps the closest-target requirement for other eligible units', () =>
    expect(combatRuleChoices(aura(['Army', 'Infantry']))[0]?.label).toBe('Within 6" · Closest eligible target'))
  it('needs only range confirmation when the recipient has the required keyword', () =>
    expect(combatRuleChoices(aura(['Army', 'Cult']))[0]?.label).toBe('Within 6"'))
  it.each(['Monster', 'Titanic'])('excludes %s even when its faction matches', (keyword) =>
    expect(combatRuleEligible(description, ['Army', keyword])).toBe(false),
  )
  it('excludes a unit from another army', () => expect(combatRuleEligible(description, ['Other', 'Cult'])).toBe(false))
  it('applies the aura to both attacking phases', () =>
    expect(combatRuleChoices(aura(['Army', 'Cult']))[0]?.effects).toEqual([
      { role: 'attacker', phases: ['ranged', 'melee'], keyword: 'SUSTAINED HITS 1' },
    ]))
  it('does not offer the offensive aura to a defender', () => expect(combatRuleAppliesTo(aura(['Army']), 'defender')).toBe(false))
  it('rejects an extra unknown effect', () =>
    expect(combatRuleChoices({ ...aura(['Army']), description: description + ' Inflict D3 mortal wounds as well.' })).toEqual([]))
  it('does not treat proximity that protects the source as a support aura', () =>
    expect(
      combatRuleRecipient(
        'While this model is within 3" of one or more other friendly CULT units, this model has the Lone Operative ability.',
      ),
    ).toBeUndefined())
  it('keeps the stronger existing Sustained Hits value', () => {
    const strong = [{ name: 'Strong', effects: [{ role: 'attacker' as const, phases: ['ranged' as const], keyword: 'Sustained Hits 2' }] }]
    const sheet = combatRuleProfiles(weapons(), strong, 'attacker')
    const buffed = combatRuleProfiles(sheet, [{ name: 'Aura', effects: combatRuleChoices(aura(['Army']))[0]!.effects }], 'attacker')
    expect(combatWeapons(buffed, [], 'ranged')[0]?.weapon?.sustained).toBe(2)
  })
  it('replaces a weaker Sustained Hits value without stacking', () => {
    const sheet = combatRuleProfiles(weapons(), [{ name: 'Aura', effects: combatRuleChoices(aura(['Army']))[0]!.effects }], 'attacker')
    const buffed = combatRuleProfiles(
      sheet,
      [{ name: 'Strong', effects: [{ role: 'attacker', phases: ['ranged'], keyword: 'Sustained Hits 2' }] }],
      'attacker',
    )
    expect(combatWeapons(buffed, [], 'ranged')[0]?.weapon?.sustained).toBe(2)
  })
})

describe('combat roles', () => {
  const unsupported = 'Weapons equipped by this unit have the [PRECISION] ability. These warriors are legends.'
  it('hides unsupported wording without requiring a classification', () =>
    expect(combatRuleAppliesTo(rule(unsupported), 'attacker')).toBe(false))
  it('keeps calculated offensive effects visible', () =>
    expect(combatRuleAppliesTo(rule('Weapons equipped by this unit have the [LETHAL HITS] ability.'), 'attacker')).toBe(true))
  it('keeps already applied profile changes visible', () =>
    expect(combatRuleAppliesTo(rule(unsupported, { included: true }), 'attacker')).toBe(true))
  it.each(['attacker', 'defender'] as const)('limits already applied defences to the defender when checking %s', (role) =>
    expect(combatRuleAppliesTo(rule('An unfamiliar defensive effect.', { appliedDefences: ['save'] }), role)).toBe(role === 'defender'),
  )
  it.each([
    ['While this model is leading a unit, weapons equipped by models in that unit have the [LETHAL HITS] ability.', 'defender'],
    ['Each time an attack targets this unit, subtract 1 from the Hit roll, unless that unit is within 6".', 'attacker'],
    ['Models in this unit have the Feel No Pain 5+ ability against mortal wounds and Psychic Attacks.', 'attacker'],
    ['At the end of your Command phase, this unit heals D3 wounds.', 'attacker'],
    ['At the end of your Command phase, this unit heals D3 wounds.', 'defender'],
  ] as const)('hides %s from the %s', (description, role) => expect(combatRuleAppliesTo(rule(description), role)).toBe(false))
  it('hides an unsupported defensive rule on the defender', () =>
    expect(
      combatRuleAppliesTo(
        rule('Each time an attack targets this unit, subtract 1 from the Hit roll, unless that unit is within 6".'),
        'defender',
      ),
    ).toBe(false))
  it.each([
    "This unit's ranged attacks that target a MONSTER/VEHICLE unit can: Re-roll one hit roll. Re-roll one wound roll. Re-roll one damage roll.",
    'Friendly ADEPTUS CUSTODES units (excluding MONSTER/VEHICLE units) within 6" of this model can\n- Re-roll hit rolls of 1\n- Re-roll wound rolls of 1',
    'Each time a WRAITH CONSTRUCT model from your army makes an attack that targets a unit with one or more Vengeful Dead tokens, add 1 to the Hit roll.',
    'Friendly HERNKYN units’ ranged attacks that target a unit within 12" have +1 to hit rolls.',
    'When a friendly PALADIN SQUAD unit is selected to fight, if the S of those attacks is lower than the T of the target, those attacks have +1 to wound rolls.',
  ])('recognises %s as an attacking rule, so the simulator names it when it cannot apply it', (description) =>
    expect(combatRuleRoles(description)).toContain('attacker'),
  )
  it.each([
    'Each time an attack targets a HAEMONCULUS COVENS unit from your army, if the Strength characteristic of that attack is greater than the Toughness characteristic of your unit, subtract 1 from the Wound roll.',
    'Attacks that target friendly CRONOS/TALOS units with a S greater than that unit’s T have -1 to wound rolls.',
    'While an enemy unit is within 12" of this model, each time a model in that unit makes a Psychic Attack, subtract 1 from the Wound roll.',
  ])('recognises %s as a defending rule only', (description) => expect(combatRuleRoles(description)).toEqual(['defender']))
  it('recognises both halves of a rule that buffs its own attacks and protects its own units', () =>
    expect(
      combatRuleRoles(
        'Each time an attack targets a HERETIC ASTARTES unit from your army, if the attacking model is Battle-shocked, subtract 1 from the Hit roll. Each time a HERETIC ASTARTES model from your army makes an attack that targets a Battle-shocked unit, add 1 to the Wound roll.',
      ),
    ).toEqual(['attacker', 'defender']))
  it('filters already projected offensive stats by role too', () =>
    expect(
      combatRuleAppliesTo(rule('Melee weapons equipped by this model have the [LETHAL HITS] ability.', { included: true }), 'defender'),
    ).toBe(false))
})

describe('conditional defence and triggered support', () => {
  it('limits conditional damage prevention to Psychic attacks and mortal wounds', () =>
    expect(
      combatRuleChoices(
        rule(
          'While a friendly ARMY unit is within 6" of the bearer, models in that unit have the Feel No Pain 5+ ability against mortal wounds and Psychic Attacks.',
          { scope: 'nearby' },
        ),
      )[0]?.effects,
    ).toEqual([{ role: 'defender', phases: ['ranged', 'melee'], psychicFeelNoPain: 5, mortalFeelNoPain: 5 }]))
  it('keeps the destruction trigger and range explicit', () =>
    expect(
      combatRuleChoices(
        rule(
          'Each time this model destroys an enemy unit, select one other friendly CULT unit within 9" of it. Until the end of the phase, each time a model in that unit makes an attack, re‑roll a Wound roll of 1.',
          { scope: 'nearby' },
        ),
      )[0],
    ).toEqual({
      label: 'After Source destroys a unit · Within 9"',
      effects: [{ role: 'attacker', phases: ['ranged', 'melee'], options: { woundReroll: 'ones' } }],
    }))
  it('recognizes the alternate damage-reduction phrasing', () =>
    expect(
      combatRuleChoices(rule('Each time an attack is allocated to this model, subtract 1 from that attack’s Damage characteristic.'))[0]
        ?.effects,
    ).toEqual([{ role: 'defender', phases: ['ranged', 'melee'], damageReduction: 1 }]))
})

it('keeps a passive reroll and its objective-dependent upgrade separate', () => {
  const passive = rule(
    'Each time a model in this unit makes an attack, re-roll a Wound roll of 1. If the target of that attack is an enemy unit within range of an objective marker, you can re-roll the Wound roll instead.',
  )
  expect([combatRuleDefault(passive), combatRuleChoices(passive).map((choice) => choice.effects[0]?.options?.woundReroll)]).toEqual([
    1,
    ['ones', 'failed'],
  ])
})

describe('Aspect Shrine tokens', () => {
  const tokens = rule(
    "Once per battle for each Aspect Shrine token this unit has, you can change the result of one Hit roll or one Wound roll made for a model in this unit (excluding **CHARACTER** models) to an unmodified 6.\n\n**Designer's Note:** Place an Aspect Shrine token next to the unit for each Aspect Shrine token it has, removing one each time this ability is used.",
    { models: 5 },
  )
  const spent = (sheet: Datasheet, choice: number, phase: 'ranged' | 'melee' = 'ranged') => {
    const active = withModelAttacks({ sheet, carriers: [], rules: [{ name: 'Buff', effects: combatRuleChoices(tokens)[choice]!.effects }] })
    const used = combatWeapons(sheet, [], phase).map((entry) => ({ ...entry, count: 1 }))
    return combatRuleWeapons(sheet, used, active.rules, 'attacker', phase, [])[0]?.unmodifiedSix
  }

  it('offers a hit or wound roll in each phase', () => {
    expect(combatRuleChoices(tokens).map((choice) => choice.label)).toEqual([
      'Shooting hit roll',
      'Shooting wound roll',
      'Melee hit roll',
      'Melee wound roll',
    ])
  })

  it('stays off until chosen', () => {
    expect(combatRuleDefault(tokens)).toBe(0)
  })

  it('changes the chosen roll in its phase', () => {
    expect(spent(weapons(), 1)).toBe('wound')
  })

  it('leaves CHARACTER models out', () => {
    expect(spent({ ...weapons(), keywords: ['Infantry', 'Character'] }, 0)).toBeUndefined()
  })
})

describe('a rule that makes two options of another active together', () => {
  const stances = rule(
    'At the start of the battle round, you can select one of the Stances below. Until the end of the battle round, that Stance is active for your army, and all units from your army that have the Stances ability gain the relevant abilities shown below.\nGUARD STANCE\n■ Improve the Ballistic Skill characteristic of ranged weapons equipped by models in this unit by 1.\nSTRIKE STANCE\n■ Improve the Weapon Skill characteristic of melee weapons equipped by models in this unit by 1.\n■ Each time a model in this unit makes an attack, if this unit is within range of an objective marker, add 1 to the Wound roll.',
    { name: 'Stances' },
  )
  const grant = rule("The Guard Stance and Strike Stance are both active for the bearer's unit.", { name: 'Grant', scope: 'attached' })
  const stanceEffects = (choices: Record<string, number>) =>
    activeCombatRules([stances, grant], choices).find((active) => active.name === 'Stances')?.effects
  const guard = { role: 'attacker', phases: ['ranged'], characteristic: { kind: 'ballistic-skill', add: -1 } }
  const strike = { role: 'attacker', phases: ['melee'], characteristic: { kind: 'weapon-skill', add: -1 } }

  it('applies both while the round selects neither', () => expect(stanceEffects({})).toEqual([guard, strike]))

  it('applies both under the condition the selected option states', () =>
    expect(stanceEffects({ 'Source:Stances': 3 })).toEqual([
      guard,
      strike,
      { role: 'attacker', phases: ['ranged', 'melee'], options: { woundModifier: 1 } },
    ]))
})

it('leaves a weapon keyword the catalogue already gives under the name the rule is credited to', () => {
  const sheet = weapons()
  const projected = {
    ...sheet,
    profiles: sheet.profiles.map((profile) => ({
      ...profile,
      values: profile.values.map((value) =>
        value.name === 'Keywords' ? { ...value, value: 'Sustained Hits 1: non-Vehicle', modifiers: ['Upgrade'] } : value,
      ),
    })),
  }
  const grant = {
    name: 'Grant',
    appliedAs: ['Upgrade'],
    effects: [{ role: 'attacker' as const, phases: ['ranged' as const], keyword: 'Sustained Hits 1', excludedTargetKeywords: ['Vehicle'] }],
  }
  expect(combatRuleProfiles(projected, [grant], 'attacker').profiles[0]!.values.at(-1)!.value).toBe('Sustained Hits 1: non-Vehicle')
})

it('adds a weapon keyword the catalogue does not give, though it gives another under the same rule', () => {
  const sheet = weapons()
  const projected = {
    ...sheet,
    profiles: sheet.profiles.map((profile) => ({
      ...profile,
      values: profile.values.map((value) => (value.name === 'Keywords' ? { ...value, value: 'Assault', modifiers: ['Grant'] } : value)),
    })),
  }
  const grant = { name: 'Grant', effects: [{ role: 'attacker' as const, phases: ['ranged' as const], keyword: 'Heavy' }] }
  expect(combatRuleProfiles(projected, [grant], 'attacker').profiles[0]!.values.at(-1)!.value).toBe('Assault, Heavy')
})

describe('combatRuleRecord', () => {
  const reading = (role: 'attacker' | 'defender', phases: ('ranged' | 'melee')[], defaultChoice: number) => ({
    compiled: { choices: [{ label: 'Active', effects: [{ role, phases, invulnerable: 4 }] }], defaultChoice },
    legacy: [],
    legacyDefault: 0,
    roles: [role],
  })

  it('applies every rule the measurement makes active, member by member', () => {
    const leader = rule('', { name: 'Ward', source: 'Leader', reading: reading('defender', ['ranged'], 1) })
    const bodyguard = rule('', { name: 'Ward', source: 'Bodyguard', reading: reading('defender', ['melee'], 0) })
    const selected = combatRuleSelections([leader, bodyguard], {})
    expect(combatRuleRecord([[bodyguard], [leader]], selected.choices)).toEqual({ applied: ['Ward'], off: [], unsupported: [] })
  })

  it('lists a rule one member counts in its profile only as applied, though another member has a same-named one left off', () => {
    const counted = rule('', { name: 'Shield', source: 'Bodyguard', included: true })
    const conditional = rule('', { name: 'Shield', source: 'Leader', reading: reading('defender', ['melee'], 0) })
    const selected = combatRuleSelections([counted, conditional], {})
    const record = combatRuleRecord([[counted], [conditional]], selected.choices)
    expect([record.applied, record.off]).toEqual([['Shield'], []])
  })

  // A unit's own Dark Pacts reads; the army's record of it is one VS Data has not read, which stays reported.
  it('reports a VS record as not calculated beside an active namesake that is not that record', () => {
    const unread = { compiled: null, legacy: [], legacyDefault: 0, roles: ['attacker' as const, 'defender' as const] }
    const own = rule('', { id: 'unit:pacts', name: 'Dark Pacts', source: 'Chaos Lord', reading: reading('defender', ['melee'], 1) })
    const army = rule('', {
      id: 'army:pacts',
      name: 'Dark Pacts',
      source: 'Army rule',
      scope: 'detachment',
      vsDataId: 'chaos-space-marines.dark-pacts',
      reading: unread,
    })
    const selected = combatRuleSelections([own, army], {})
    expect(combatRuleRecord([[own, army]], selected.choices)).toEqual({ applied: ['Dark Pacts'], off: [], unsupported: ['Dark Pacts'] })
  })
})

// Two Detachments can each list a Stratagem of one name and cost, as two VS records.
it('chooses two same-named Stratagems of different VS records apart', () => {
  const first = rule('', {
    id: 'stratagem:a',
    name: 'Exit the Stage',
    source: '1 CP',
    scope: 'stratagem',
    vsDataId: 'aeldari.ghosts-of-the-webway.exit-the-stage',
    reading: {
      compiled: { choices: [{ label: 'Active', effects: [{ role: 'defender', phases: ['ranged'], invulnerable: 4 }] }], defaultChoice: 0 },
      legacy: [],
      legacyDefault: 0,
      roles: ['defender'],
    },
  })
  const second = { ...first, id: 'stratagem:b', vsDataId: 'aeldari.fateful-performance.exit-the-stage' }
  const selected = combatRuleSelections([first, second], { 'stratagem:b': 1 })
  expect([selected.rules.length, selected.active([first, second]).length]).toEqual([2, 1])
})

// The simulator's weapon cards and the catalogue both print a changed characteristic through this, so its limits and
// rolls decide what a player reads and what the calculation is given.
describe('adjusting a weapon characteristic', () => {
  const adjusted = (
    name: string,
    value: string,
    add: number,
    more: { set?: number | DiceExpression; multiply?: number; divide?: number; dice?: readonly DiceExpression[] } = {},
  ) => adjustedCharacteristic({ name, value }, add, ['Buff'], more.set, more.multiply, more.divide, more.dice).value
  const d3: DiceExpression = { dice: 1, sides: 3, bonus: 0 }

  it.each([
    ['adds to Strength', 'S', '4', 1, {}, '5'],
    ['keeps Strength at 1 or more', 'S', '2', -3, {}, '1'],
    ['keeps Ballistic Skill at 2+ or worse', 'BS', '3+', -2, {}, '2+'],
    ['keeps Weapon Skill at 2+ or worse', 'WS', '2+', -1, {}, '2+'],
    ['keeps Weapon Skill at 6+ or better', 'WS', '5+', 3, {}, '6+'],
    ['improves Armour Penetration', 'AP', '-1', -1, {}, '-2'],
    ['improves Armour Penetration printed as a dash', 'AP', '-', -1, {}, '-1'],
    ['keeps Armour Penetration at 0 or better', 'AP', '-1', 2, {}, '0'],
    ['extends Range, keeping its inches', 'Range', '24"', 6, {}, '30"'],
    ['adds to a fixed Attacks of two digits', 'A', '10', 1, {}, '11'],
    ['adds to a rolled Attacks', 'A', 'D6', 1, {}, 'D6+1'],
    ['takes a rolled Attacks bonus down to none', 'D', 'D3+1', -1, {}, 'D3'],
    ['sets Strength before adding to it', 'S', '4', 1, { set: 8 }, '9'],
    ['sets Damage to a roll', 'D', '1', 0, { set: { dice: 1, sides: 6, bonus: 0 } }, 'D6'],
    ['ignores a multiplier on a characteristic that is not rolled', 'S', '4', 1, { multiply: 2 }, '5'],
    ['multiplies a fixed Attacks', 'A', '3', 0, { multiply: 2 }, '6'],
    ['divides a fixed Damage, rounding up', 'D', '3', 0, { divide: 2 }, '2'],
    ['adds dice to a fixed Damage', 'D', '2', 0, { dice: [d3] }, 'D3+2'],
    ['adds dice of the same size together', 'A', 'D6', 0, { dice: [{ dice: 1, sides: 6, bonus: 0 }] }, '2D6'],
    // The weapon parser reads none of these, so the calculation refuses the weapon rather than approximate it.
    ['writes out dice of two sizes', 'D', 'D6', 0, { dice: [d3] }, 'D6+D3'],
    ['writes out a multiplied roll', 'A', 'D6', 1, { multiply: 2 }, '2×(D6)+1'],
    ['writes out a divided roll', 'D', 'D6', 0, { divide: 2 }, '(D6)÷2'],
    ['takes from a roll it wrote out, which stays refused', 'A', '2×(D6)', -1, {}, '2×(D6)-1'],
  ] as const)('%s', (_, name, value, add, more, expected) => expect(adjusted(name, value, add, more)).toBe(expected))

  it.each([
    ['a rolled bonus it would take below none', 'A', 'D6+1', -2, {}],
    ['a value that is no number', 'S', 'User', 1, {}],
    ['a rolled Strength', 'S', '2D6', 1, {}],
    ['a dash outside Armour Penetration', 'S', '-', 1, {}],
    ['a value that is no roll it can multiply', 'A', 'User', 0, { multiply: 2 }],
  ] as const)('leaves %s as printed', (_, name, value, add, more) => expect(adjusted(name, value, add, more)).toBe(value))

  it('keeps the printed value and every rule that changed it across changes', () => {
    const once = adjustedCharacteristic({ name: 'S', value: '4' }, 1, ['Buff'])
    const twice = adjustedCharacteristic(once, 1, ['Buff', 'Oath'])
    expect(twice).toEqual({ name: 'S', value: '6', baseValue: '4', modifiers: ['Buff', 'Oath'] })
  })
})

describe('a weapon ability the attacks lose', () => {
  const lose = (keywords: string, ...losses: [string, string][]) => {
    const sheet = weapons()
    sheet.profiles[0]!.values.find((value) => value.name === 'Keywords')!.value = keywords
    const opposing = losses.map(([name, lostKeyword]) => ({
      name,
      effects: [{ role: 'defender' as const, phases: ['ranged' as const], lostKeyword }],
    }))
    return combatRuleProfiles(sheet, [], 'attacker', [], opposing).profiles[0]!.values.find((value) => value.name === 'Keywords')
  }

  it('leaves the rest of the keywords, crediting only the rule that took one away', () =>
    expect(lose('Lethal Hits, Heavy, Assault', ['Curse', 'Lethal Hits'], ['Hex', 'Lance'])).toEqual({
      name: 'Keywords',
      value: 'Heavy, Assault',
      baseValue: 'Lethal Hits, Heavy, Assault',
      modifiers: ['Curse'],
    }))
  it('prints a dash once the attacks lose their only ability', () => expect(lose('Lethal Hits', ['Curse', 'Lethal Hits'])?.value).toBe('-'))
  it('leaves a weapon without the ability as printed', () =>
    expect(lose('Heavy', ['Curse', 'Lethal Hits'])).toEqual({ name: 'Keywords', value: 'Heavy' }))
})

describe('wounds remaining', () => {
  it.each([
    ['1-3 wounds remaining', { min: 1, max: 3 }],
    ['This model has 4–6 wounds remaining', { min: 4, max: 6 }],
    ['10-12 wounds remaining', { min: 10, max: 12 }],
    ['Damaged: 1-3 wounds remaining', null],
    ['1-3 wounds remaining while it is in cover', null],
  ])('reads "%s" as a range', (label, range) => expect(woundsRemainingRange(label)).toEqual(range))

  const damaged = rule('', {
    id: 'damaged',
    reading: {
      compiled: {
        choices: ['4-6 wounds remaining', '1-3 wounds remaining'].map((label) => ({
          label,
          effects: [{ role: 'attacker' as const, phases: ['ranged' as const], options: { hitModifier: -1 } }],
        })),
        defaultChoice: 0,
      },
      legacy: [],
      legacyDefault: 0,
      roles: ['attacker'],
    },
  })
  const other = rule('', { id: 'other', reading: { compiled: { choices: [], defaultChoice: 0 }, legacy: [], legacyDefault: 0, roles: [] } })
  const start = (models: number, damage: number, wounds?: number) =>
    combatDamageStateSelections([damaged, other], { models, damage, wounds })

  it('starts a lone model on the choice its wounds left fall in', () =>
    expect([start(1, 3, 7), start(1, 5, 7)]).toEqual([{ damaged: 1 }, { damaged: 2 }]))
  it('starts it on no choice while its wounds left fall in none', () => expect(start(1, 0, 7)).toEqual({ damaged: 0 }))
  it('keeps the default for a squad or a model whose wounds are unknown', () => expect([start(2, 3, 7), start(1, 3)]).toEqual([{}, {}]))
})

it('names the attached rules whose defences a unit already counts, from the rules asked about', () => {
  const ward = rule('', { id: 'ward', source: 'Leader', scope: 'attached', appliedDefences: ['save'] })
  const own = rule('', { id: 'own', source: 'Squad', appliedDefences: ['save'] })
  const plain = rule('', { id: 'plain', source: 'Ancient', scope: 'attached' })
  const elsewhere = rule('', { id: 'elsewhere', source: 'Captain', scope: 'attached', appliedDefences: ['toughness'] })
  expect(combatRuleSelections([ward, own, plain, elsewhere], {}).appliedDefenceSources([ward, own, plain])).toEqual(['Leader'])
})
