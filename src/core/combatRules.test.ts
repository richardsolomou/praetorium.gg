import { describe, expect, it } from 'vitest'
import type { Datasheet } from '../contracts/catalogue'
import type { CombatInput, CombatOptions, CombatPhase, CombatTargetGroup, DiceExpression } from './combat'
import { D3, D6, flat, profileValues, ruleFixture } from './combat.fixtures'
import { combatWeapons } from './combatProfiles'
import {
  activeCombatRules,
  adjustedCharacteristic,
  choiceWoundsRemaining,
  combatDamageStateSelections,
  damageStateOf,
  combatRuleSelections,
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
  type CombatRuleChoice,
  type CombatRuleEffect,
  type CombatJudging,
  type CombatRuleJudge,
  type CombatTarget,
  judgedCombatRule,
} from './combatRules'
import { datasheetFixture } from './datasheet.fixtures'

const combatRuleEligible = (description: string, keywords: readonly string[]) => combatTargetAdmits(combatRuleTarget(description), keywords)
const rangedAttack = { role: 'attacker' as const, phases: ['ranged' as const] }
const rangedDefence = { role: 'defender' as const, phases: ['ranged' as const] }
/** The effects of the first choice the wording offers. */
const effectsOf = (description: string, extra: Partial<CombatRule> = {}) => combatRuleChoices(ruleFixture(description, extra))[0]!.effects
/** What a rule VS Data records reads as, without its wording. */
const recorded = (
  choices: CombatRuleChoice[],
  more: Partial<NonNullable<CombatRule['reading']>> = {},
): NonNullable<CombatRule['reading']> => ({
  compiled: { choices, defaultChoice: 0 },
  legacy: [],
  legacyDefault: 0,
  roles: ['attacker'],
  ...more,
})
const defender = (group: Partial<CombatTargetGroup> = {}): CombatInput['target'] => ({
  groups: [{ models: 1, toughness: 4, save: 3, invulnerable: null, wounds: 1, ...group }],
  feelNoPain: null,
})
/** A rule in play for the first choice its wording offers. */
const buff = (description: string, extra: Partial<CombatRule> = {}): ActiveCombatRule => ({
  name: extra.name ?? 'Buff',
  effects: effectsOf(description, extra),
})
const inPlay = (...effects: ActiveCombatRule['effects']): ActiveCombatRule[] => [{ name: 'Rule', effects }]

const weapons = (): Datasheet =>
  datasheetFixture({
    keywords: ['Infantry'],
    profiles: [
      {
        id: 'gun',
        name: 'Rifle',
        type: 'Ranged Weapons',
        count: 1,
        values: profileValues({ A: 'D6', BS: '3+', S: '4', AP: '-1', D: '2', Keywords: '' }),
      },
      {
        id: 'blade',
        name: 'Blade',
        type: 'Melee Weapons',
        count: 1,
        values: profileValues({ A: '3', WS: '3+', S: '4', AP: '-1', D: '2', Keywords: '' }),
      },
    ],
  })
const characteristic = (sheet: Datasheet, name: string, profile = 0) =>
  sheet.profiles[profile]!.values.find((value) => value.name === name)!
/** The sheet's first weapon of the phase as the attacker's rules, and the opponent's, leave it. */
const attackWith = (phase: CombatPhase, rules: ActiveCombatRule[], sheet = weapons(), opposing: ActiveCombatRule[] = []) =>
  combatWeapons(combatRuleProfiles(sheet, rules, 'attacker', [], opposing), [], phase)[0]?.weapon
const carried = (sheet: Datasheet, phase: CombatPhase) => combatWeapons(sheet, [], phase).map((entry) => ({ ...entry, count: 1 }))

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
  const pulse = ruleFixture(
    '**Target:** One **CRYPTEK** model from your army.\n\n**Effect:** Until the end of the phase, weapons equipped by friendly **NECRONS** models have the **[IGNORES COVER]** ability.',
    { scope: 'stratagem', phases: ['ranged'] },
  )
  const immortals: CombatRuleJudge = {
    origin: 'listed',
    keywords: ['Necrons', 'Infantry'],
    unitKeywords: ['Necrons', 'Infantry'],
    supportKeywords: [],
  }
  /** As another unit's ability, and as one from inside its own attached unit. */
  const support: CombatRuleJudge = { ...immortals, origin: 'support' }
  const led: CombatRuleJudge = { ...support, attached: true }
  it('keeps a support stratagem off a unit while nothing in the roster can be its source', () =>
    expect(judgedCombatRule(pulse, immortals)).toBeNull())
  it('applies a support stratagem to its eligible recipient once the roster holds its source', () =>
    expect(judgedCombatRule(pulse, { ...immortals, supportKeywords: [{ keywords: ['Necrons', 'Cryptek'] }] })?.scope).toBe('stratagem'))
  it('reads another unit’s aura as reaching this unit nearby', () =>
    expect(
      judgedCombatRule(
        ruleFixture(
          'While a friendly **NECRONS** unit is within 6" of this model, each time a model in that unit makes an attack, re-roll a Hit roll of 1.',
        ),
        support,
      )?.scope,
    ).toBe('nearby'))
  describe('an aura written as what nearby units can do', () => {
    const captain = ruleFixture(
      'Friendly NECRONS units (excluding MONSTER/VEHICLE units) within 6" of this model can\n- Re-roll hit rolls of 1\n- Re-roll wound rolls of 1',
    )
    it('reaches another unit nearby', () => expect(judgedCombatRule(captain, support)?.scope).toBe('nearby'))
    it('needs no range check inside its own attached unit', () => expect(judgedCombatRule(captain, led)?.scope).toBe('attached'))
    it('stays off a unit it excludes', () => expect(judgedCombatRule(captain, { ...support, keywords: ['Necrons', 'Vehicle'] })).toBeNull())
  })
  it.each([
    "This unit's melee attacks have +1 A.",
    'This unit has Feel No Pain 4+ against mortal wounds.',
    'Melee attacks that target this unit have -1 to hit rolls.',
    'While a NOBLE model is leading this unit, each time an attack targets this unit, subtract 1 from the Wound roll.',
    'Each time an attack is allocated to a model\u00a0in this unit, subtract 1 from the Damage characteristic of that attack.',
  ])('shares %s across its attached unit', (description) => expect(judgedCombatRule(ruleFixture(description), led)?.scope).toBe('attached'))
  it('reads an aura from a unit as reaching other units nearby', () =>
    expect(
      judgedCombatRule(
        ruleFixture(
          'While a friendly NECRONS unit is within 6" of this unit, models in that unit have the Feel No Pain 5+ ability against Psychic Attacks.',
        ),
        support,
      )?.scope,
    ).toBe('nearby'))
  it('keeps a one-off charge trigger with the unit that rolls it', () =>
    expect(
      judgedCombatRule(
        ruleFixture(
          'Each time this unit ends a Charge move, select one enemy unit within Engagement Range of it and roll one D6 for each model in this unit: for each 4+, that enemy unit suffers 1 mortal wound.',
        ),
        led,
      ),
    ).toBeNull())
  it("keeps an enhancement's single-model effect with its bearer", () =>
    expect(judgedCombatRule(ruleFixture("The bearer's melee weapons have +1 A."), led)).toBeNull())
  describe("a unit's ability written as what its attacks have", () => {
    const slayer = ruleFixture("This unit's melee attacks that target a unit with a T greater than this unit's T have +1 to wound rolls.")
    it('reaches the rest of its attached unit', () => expect(judgedCombatRule(slayer, led)?.scope).toBe('attached'))
    it('stays with its own unit otherwise', () => expect(judgedCombatRule(slayer, support)).toBeNull())
  })
  it('leaves out another unit’s ability that reaches no other unit', () =>
    expect(judgedCombatRule(ruleFixture('Each time this model makes an attack, re-roll a Hit roll of 1.'), support)).toBeNull())
  it('leaves out its own ability that selects another unit', () =>
    expect(
      judgedCombatRule(ruleFixture('In your Shooting phase, select one other friendly **NECRONS** unit within 6" of this model.'), {
        ...immortals,
        origin: 'own',
      }),
    ).toBeNull())
})

// A roster reads a VS Data rule's place from its record's judging (`recordedCombatText`), not its words.
describe('judging a rule by its record', () => {
  const plusOne = recorded([{ label: 'Rule', effects: [{ ...rangedAttack, options: { hitModifier: 1 } }] }])
  const only = (...keywords: string[]): CombatTarget => ({ excluded: [], allowed: [keywords] })
  const placed = (
    judging: Partial<CombatJudging>,
    judge: Partial<CombatRuleJudge>,
    { scope = 'unit', reading = plusOne }: { scope?: CombatRule['scope']; reading?: NonNullable<CombatRule['reading']> } = {},
  ): Pick<CombatRule, 'scope' | 'own' | 'keywords' | 'sourcePicks'> | null => {
    const rule = judgedCombatRule(
      ruleFixture('', { scope }),
      { origin: 'listed', keywords: ['Necrons', 'Infantry'], unitKeywords: ['Necrons', 'Infantry'], supportKeywords: [], ...judge },
      { judging: { target: null, ...judging }, readingFor: () => reading },
    )
    return rule && { scope: rule.scope, own: rule.own, keywords: rule.keywords, sourcePicks: rule.sourcePicks }
  }
  const necrons = ['Necrons', 'Infantry']
  it.each<[string, Partial<CombatJudging>, Partial<CombatRuleJudge>, ReturnType<typeof placed>]>([
    [
      'its own leading ability on a unit it leads none of',
      { leading: true },
      { origin: 'own' },
      { scope: 'unit', own: true, keywords: necrons },
    ],
    [
      'its own ability that is no leading one on a unit a leader leads',
      {},
      { origin: 'own', attached: true },
      { scope: 'unit', own: true, keywords: necrons },
    ],
    ['its own ability that selects another unit', { selectsOther: true }, { origin: 'own' }, null],
    ["another unit's aura, as no ability of its own", { recipient: true }, { origin: 'support' }, { scope: 'nearby', keywords: necrons }],
    [
      'an Order, with the keywords of the unit that fields it',
      { orders: { target: null } },
      { origin: 'army', keywords: ['Militarum'] },
      { scope: 'unit', keywords: ['Militarum'] },
    ],
  ])('places %s', (_, judging, judge, expected) => expect(placed(judging, judge)).toEqual(expected))

  it('leaves out a record whose choices give nothing, but keeps one naming options a datasheet tracks', () => {
    const option = (name: string) => ({ label: name, option: name, effects: [] })
    expect([
      placed({}, {}, { reading: recorded([{ label: 'Rule', effects: [] }]) }),
      placed({}, {}, { reading: recorded([option('Lethal Hits'), option('Sustained Hits 1')]) })?.scope,
    ]).toEqual([null, 'unit'])
  })

  it.each<[string, Partial<CombatJudging>, Partial<CombatRuleJudge>, ReturnType<typeof placed>]>([
    [
      'a CHARACTER Stratagem on a unit its CHARACTER leads',
      { target: only('Character') },
      { unitKeywords: [...necrons, 'Character'] },
      { scope: 'stratagem', keywords: necrons },
    ],
    [
      'a Stratagem whose target only some sources match, with the pick of each',
      { target: only('Cryptek'), recipient: true, recipientTarget: only('Necrons') },
      {
        supportKeywords: [
          { keywords: ['Necrons', 'Cryptek'], pick: 1 },
          { keywords: ['Necrons'] },
          { keywords: ['Necrons', 'Cryptek'], pick: 3 },
        ],
      },
      { scope: 'stratagem', keywords: necrons, sourcePicks: [1, 3] },
    ],
    [
      'a Stratagem with a source that needs no pick, without picks',
      { target: only('Cryptek'), recipient: true, recipientTarget: only('Necrons') },
      { supportKeywords: [{ keywords: ['Necrons', 'Cryptek'], pick: 1 }, { keywords: ['Necrons', 'Cryptek'] }] },
      { scope: 'stratagem', keywords: necrons },
    ],
    [
      'no Stratagem while no source matches its target',
      { target: only('Cryptek'), recipient: true, recipientTarget: only('Necrons') },
      { supportKeywords: [{ keywords: ['Necrons'], pick: 1 }] },
      null,
    ],
    [
      'no Stratagem whose recipient this unit is not',
      { target: only('Cryptek'), recipient: true, recipientTarget: only('Vehicle') },
      { supportKeywords: [{ keywords: ['Necrons', 'Cryptek'] }] },
      null,
    ],
  ])('holds %s', (_, judging, judge, expected) => expect(placed(judging, judge, { scope: 'stratagem' })).toEqual(expected))

  // A Detachment rule's target reads the unit's own keywords: a leader's do not bring it onto the unit, nor a source.
  it.each<[string, Partial<CombatJudging>, Partial<CombatRuleJudge>]>([
    ['for CHARACTER units on a unit a CHARACTER leads', { target: only('Character') }, { unitKeywords: [...necrons, 'Character'] }],
    [
      'for another unit beside one it can target',
      { target: only('Cryptek'), recipient: true, recipientTarget: only('Necrons') },
      { supportKeywords: [{ keywords: ['Necrons', 'Cryptek'] }] },
    ],
  ])('leaves out a Detachment rule %s', (_, judging, judge) => expect(placed(judging, judge, { scope: 'detachment' })).toBeNull())
})

// Combat Doctrines changes no roll; what it gives, [ASSAULT] and Advancing before a charge, acts outside the damage.
it('leaves out of not calculated a rule whose reading changes no roll and shows what it gives, but not one showing nothing', () => {
  const doctrine = (option: string, effects: ActiveCombatRule['effects']) => ({ label: option, option, effects })
  const doctrines = (shown?: ReturnType<typeof doctrine>[]) =>
    ruleFixture('', {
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
  const picked = ruleFixture('', {
    reading: recorded([blessing('Warp Blades', 'Lance'), blessing('Martial Excellence', 'Lethal Hits')], { picks: 2 }),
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
  const blessings = ruleFixture('', {
    reading: recorded(
      [
        blessing('Martial Excellence', 'Sustained Hits 1'),
        blessing('Warp Blades', 'Lethal Hits'),
        blessing('Decapitating Strikes', 'Devastating Wounds'),
      ],
      { picks: 2 },
    ),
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
  const picked = ruleFixture('', {
    reading: recorded([option('Blood and Fire'), option('Rage'), option('Fury')], { picks: 3 }),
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
  const orders = ruleFixture(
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
        values: profileValues({ A: '1', BS: '4+', Keywords: keywords }),
      })),
    })
    const active = [buff('Improve the Attacks characteristic of Rapid Fire weapons equipped by models in this unit by 1.')]
    expect(combatRuleProfiles(sheet, active, 'attacker').profiles.map((profile) => profile.values[0]!.value)).toEqual(['2', '1'])
  })
  it.each([
    [5, 4],
    [3, 3],
    [2, 2],
  ])('improve a %i+ Save to %i+ but never past 3+', (save, improved) => {
    const target = defender({ toughness: 3, save })
    const cover = buff(
      "Improve the Save characteristic of models in this unit by 1 (this cannot improve a model's Save to better than 3+).",
    )
    expect(combatRuleDefences(target, [cover], 'ranged').groups[0]!.save).toBe(improved)
  })
})

describe('combat rule effects', () => {
  it('applies an incoming damage replacement to the attacking weapons, not those of its own unit', () => {
    const defensive = buff('Each time an attack is allocated to this model, change the Damage characteristic of that attack to 1.')
    expect(attackWith('ranged', [], weapons(), [defensive])?.damage).toEqual(flat(1))
    expect(attackWith('ranged', [defensive])?.damage).toEqual(flat(2))
  })
  it('adds dice to a weapon’s Damage', () => {
    const active = inPlay({ ...rangedAttack, characteristic: { kind: 'damage', add: D3 } })
    expect(attackWith('ranged', active)?.damage).toEqual({ dice: 1, sides: 3, bonus: 2 })
  })
  it('halves a weapon’s Damage, rounding up', () => {
    const sheet = weapons()
    characteristic(sheet, 'D').value = '3'
    const active = inPlay({ ...rangedAttack, characteristic: { kind: 'damage', divide: 2 } })
    expect(attackWith('ranged', active, sheet)?.damage.bonus).toBe(2)
  })
  it('refuses a weapon whose Attacks dice a rule multiplies', () => {
    const active = inPlay({ ...rangedAttack, characteristic: { kind: 'attacks', multiply: 2 } })
    expect(attackWith('ranged', active)).toBeNull()
  })
  it('extends a weapon’s Range', () => {
    const sheet = weapons()
    sheet.profiles[0]!.values.unshift({ name: 'Range', value: '12"' })
    const active = inPlay({ ...rangedAttack, characteristic: { kind: 'range', add: 6 } })
    expect(attackWith('ranged', active, sheet)?.range).toBe(18)
  })
  it('takes away a weapon ability the attacks lose', () => {
    const sheet = weapons()
    characteristic(sheet, 'Keywords').value = 'Lethal Hits, Heavy'
    const active = inPlay({ ...rangedDefence, lostKeyword: 'Lethal Hits' })
    expect(attackWith('ranged', [], sheet, active)?.lethal).toBe(false)
  })
  it('gives a weapon ability only to weapons without another', () => {
    const sheet = weapons()
    characteristic(sheet, 'Keywords').value = 'Torrent'
    const both: CombatPhase[] = ['ranged', 'melee']
    const active = inPlay({ ...rangedAttack, phases: both, keyword: 'Lethal Hits', lacksWeaponKeyword: 'Torrent' })
    const given = combatRuleProfiles(sheet, active, 'attacker')
    expect([0, 1].map((profile) => characteristic(given, 'Keywords', profile).value)).toEqual(['Torrent', 'Lethal Hits'])
  })
  it('re-rolls the hits of only the weapons a rule names by their ability', () => {
    const sheet = weapons()
    characteristic(sheet, 'Keywords').value = 'Assault'
    const used = [{ weapon: combatWeapons(sheet, [], 'ranged')[0]!.weapon, count: 1, profile: sheet.profiles[0]! }]
    const active = inPlay({ ...rangedAttack, requiresWeaponKeyword: 'Assault', options: { hitReroll: 'failed' } })
    expect(combatRuleWeapons(sheet, used, active, 'attacker', 'ranged', [])[0]?.hitReroll).toBe('failed')
  })
  it('finds any Anti weapon for a rule that names no target', () => {
    const sheet = weapons()
    characteristic(sheet, 'Keywords').value = 'Anti-Infantry 4+'
    const active = inPlay({ ...rangedAttack, requiresWeaponKeyword: 'Anti', options: { hitReroll: 'failed' } })
    expect(combatRuleWeapons(sheet, carried(sheet, 'ranged'), active, 'attacker', 'ranged', [])[0]?.hitReroll).toBe('failed')
  })
  it('sets a model’s Wounds before adding to them', () => {
    const target = defender({ toughness: 6, wounds: 3 })
    expect(
      combatRuleDefences(target, inPlay({ ...rangedDefence, unitStat: { kind: 'wounds', set: 4 }, wounds: 1 }), 'ranged').groups[0]!.wounds,
    ).toBe(5)
  })
  it('sets a model’s Save even when it is worse, before improving it', () => {
    const target = defender({ wounds: 3 })
    const set = { ...rangedDefence, save: 5 }
    const improve = { ...rangedDefence, improveSave: { by: 1, best: 3 } }
    expect(combatRuleDefences(target, inPlay(set), 'ranged').groups[0]!.save).toBe(5)
    expect(combatRuleDefences(target, inPlay(set, improve), 'ranged').groups[0]!.save).toBe(4)
  })
  it('re-rolls the saving throws a rule lets the defender re-roll', () => {
    const target = defender({ toughness: 6, wounds: 3 })
    expect(combatRuleDefences(target, inPlay({ ...rangedDefence, saveReroll: 'ones' }), 'ranged').saveReroll).toBe('ones')
  })
  it('retains feel no pain when the toughness bonus is already projected', () => {
    expect(
      effectsOf("Add 1 to the bearer's Toughness characteristic and the bearer has the Feel No Pain 5+ ability.", {
        appliedDefences: ['toughness'],
      }),
    ).toEqual([{ role: 'defender', phases: ['ranged', 'melee'], feelNoPain: 5 }])
  })
  it('keeps random Sustained Hits when a weaker fixed grant is added', () => {
    const sheet = weapons()
    characteristic(sheet, 'Keywords').value = 'Sustained Hits D3'
    const active = [buff('Ranged weapons equipped by models in this unit have the [SUSTAINED HITS 1] ability.')]
    expect(attackWith('ranged', active, sheet)?.sustained).toEqual(D3)
  })
  it.each(['ranged', 'melee'] as const)(
    'applies enemy Toughness and armour penalties without changing invulnerable saves in %s',
    (phase) => {
      const target = defender({ models: 5, invulnerable: 4, wounds: 2 })
      const both: CombatPhase[] = ['ranged', 'melee']
      const aura = inPlay(
        { role: 'attacker', phases: both, targetToughness: -1 },
        { role: 'attacker', phases: both, targetSaveModifier: 1 },
      )
      expect(combatRuleDefences(target, [], phase, [...aura, ...aura]).groups[0]).toMatchObject({ toughness: 3, save: 4, invulnerable: 4 })
    },
  )
  it('does not apply a defending aura to its own Toughness or armour', () => {
    const target = defender({ models: 5, wounds: 2 })
    expect(
      combatRuleDefences(
        target,
        inPlay({ role: 'attacker', phases: ['ranged', 'melee'], targetToughness: -1, targetSaveModifier: 1 }),
        'ranged',
      ).groups[0],
    ).toMatchObject({ toughness: 4, save: 3 })
  })
  it('combines opposing Toughness changes before applying characteristic limits', () => {
    const target = defender({ toughness: 1, save: 7 })
    expect(
      combatRuleDefences(
        target,
        inPlay({ role: 'defender', phases: ['melee'], toughness: 1 }),
        'melee',
        inPlay({ role: 'attacker', phases: ['melee'], targetToughness: -1, targetSaveModifier: 1 }),
      ).groups[0],
    ).toMatchObject({ toughness: 1, save: 7 })
  })
  it('keeps enemy characteristic penalties within their phase', () => {
    const target = defender()
    expect(
      combatRuleDefences(target, [], 'ranged', inPlay({ role: 'attacker', phases: ['melee'], targetToughness: -1, targetSaveModifier: 1 }))
        .groups[0],
    ).toMatchObject({ toughness: 4, save: 3 })
  })
  it('carries a not-stronger wound condition only onto melee weapons', () => {
    const sheet = weapons()
    const active = [
      buff(
        'Each time a model in this unit makes a melee attack, if the Strength characteristic of that attack is less than or equal to the Toughness characteristic of the target, add 1 to the Wound roll.',
      ),
    ]
    expect(
      (['ranged', 'melee'] as const).map(
        (phase) => combatRuleWeapons(sheet, carried(sheet, phase), active, 'attacker', phase, [])[0]?.notStrongerWoundModifier,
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
    const active = [buff(weaponReplacement)]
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
    characteristic(sheet, 'D').value = 'D6'
    const buffs = [
      buff(weaponReplacement),
      buff('Add 1 to the Damage characteristic of ranged weapons equipped by this model.', { name: 'Bonus' }),
    ]
    if (reverse) buffs.reverse()
    expect(attackWith('ranged', buffs, sheet)?.damage).toEqual(flat(4))
  })
  it('checks existing abilities for each weapon before the same rule grants Sustained Hits', () => {
    const sheet = weapons()
    sheet.profiles.push({
      ...sheet.profiles[0]!,
      id: 'sustained',
      name: 'Burst rifle',
      values: sheet.profiles[0]!.values.map((value) => (value.name === 'Keywords' ? { ...value, value: 'Sustained Hits 1' } : value)),
    })
    const active = [buff(existingAbilityUpgrade, { scope: 'stratagem' })]
    const used = carried(combatRuleProfiles(sheet, active, 'attacker'), 'ranged')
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
      buff(existingAbilityUpgrade, { scope: 'stratagem' }),
      buff('Ranged weapons equipped by models in this unit have the [SUSTAINED HITS 2] ability.', { name: 'Aura' }),
    ]
    const used = carried(combatRuleProfiles(sheet, active, 'attacker'), 'ranged')
    expect(combatRuleWeapons(sheet, used, active, 'attacker', 'ranged', [])[0]).toMatchObject({ sustained: 2, criticalHit: 5 })
  })
  it('does not apply a ranged existing-ability upgrade in melee', () => {
    const sheet = weapons()
    const active = [buff(existingAbilityUpgrade, { scope: 'stratagem' })]
    const used = carried(combatRuleProfiles(sheet, active, 'attacker'), 'melee')
    expect(combatRuleWeapons(sheet, used, active, 'attacker', 'melee', [])[0]).toMatchObject({ sustained: 0 })
    expect(combatRuleWeapons(sheet, used, active, 'attacker', 'melee', [])[0]?.criticalHit).toBeUndefined()
  })
  it('does not mistake the opposing aura for an already applied friendly aura with the same name', () => {
    const active = buff(
      'While a friendly ARMY unit is within 3" of this model, each time a model in that unit makes an attack, improve the Armour Penetration characteristic of that attack by 1, and each time an attack targets that unit, worsen the Armour Penetration characteristic of that attack by 1.',
    )
    const sheet = weapons()
    Object.assign(characteristic(sheet, 'AP'), { value: '-2', baseValue: '-1', modifiers: ['Buff'] })
    expect(attackWith('ranged', [active], sheet, [active])?.ap).toBe(-1)
  })
  it.each<[string, string, Partial<ActiveCombatRule>]>([
    ['to an enhancement', 'Murdermind', { name: 'Cold Fervour', appliedAs: ['Cursed Legion', 'Murdermind'] }],
    ['under another case', 'Relic shield', { name: 'Relic Shield' }],
  ])('does not reapply a rule the catalogue credits %s', (_, credit, rule) => {
    const sheet = weapons()
    Object.assign(characteristic(sheet, 'S', 1), { value: '6', baseValue: '4', modifiers: [credit] })
    const active = { ...buff('Add 2 to the Strength characteristic of weapons equipped by models in this unit.'), ...rule }
    expect(attackWith('melee', [active], sheet)?.strength).toBe(6)
  })
  describe("a change the catalogue credits to the unit's name", () => {
    const pierce = 'Improve the Armour Penetration characteristic of melee weapons equipped by models in this unit by 1.'
    const strengthen = 'Add 1 to the Strength characteristic of melee weapons equipped by models in this unit.'
    const sustain = 'Melee weapons equipped by models in this unit have the [SUSTAINED HITS 2] ability.'
    const own = (name: string, text: string) => ({
      name,
      source: 'Unit',
      own: true as const,
      effects: effectsOf(text),
    })
    const credited = (name: string, value: string, baseValue: string) => {
      const sheet = weapons()
      Object.assign(characteristic(sheet, name, 1), { value, baseValue, modifiers: ['Unit'] })
      return sheet
    }
    const melee = (sheet: Datasheet, rules: ActiveCombatRule[]) => attackWith('melee', rules, sheet)

    it("does not reapply the unit's own rule", () => expect(melee(credited('AP', '-2', '-1'), [own('Aura', pierce)])?.ap).toBe(-2))
    it('still applies a namesake unit’s rule that is not the unit’s own', () => {
      const { own: _own, ...nearby } = own('Aura', pierce)
      expect(melee(credited('AP', '-2', '-1'), [nearby])?.ap).toBe(-3)
    })
    it('still applies a second ability beyond the printed change', () =>
      expect(melee(credited('S', '5', '4'), [own('First', strengthen), own('Second', strengthen)])?.strength).toBe(6))
    it('still grants a keyword whose kind the weapon printed before the change', () =>
      expect(melee(credited('Keywords', 'Sustained Hits 1, Assault', 'Sustained Hits 1'), [own('Fury', sustain)])?.sustained).toBe(2))
    it('still grants a stronger numbered keyword than the one the change added', () =>
      expect(melee(credited('Keywords', 'Sustained Hits 1', ''), [own('Fury', sustain)])?.sustained).toBe(2))
    it('leaves the share of a rule credited by its own name out of what the unit spends', () => {
      const sheet = credited('S', '6', '4')
      characteristic(sheet, 'S', 1).modifiers = ['Unit', 'Named']
      const named = { name: 'Named', effects: effectsOf(strengthen) }
      expect(melee(sheet, [own('First', strengthen), own('Second', strengthen), named])?.strength).toBe(7)
      expect(melee(sheet, [own('First', strengthen), own('Second', strengthen)])?.strength).toBe(7)
    })
    it('still grants a keyword for any target beside one the change limited to some', () => {
      const sheet = credited('Keywords', 'Sustained Hits 1: non-Vehicle', '')
      const fury = own('Fury', sustain)
      const granted = combatRuleProfiles(sheet, [fury], 'attacker', ['Vehicle'])
      expect(characteristic(granted, 'Keywords', 1).value).toBe('SUSTAINED HITS 2')
      expect(combatWeapons(granted, ['Infantry'], 'melee')[0]?.weapon?.sustained).toBe(2)
    })
    it("counts a leader's leading ability as its own once it reaches the unit it leads", () => {
      const leading = judgedCombatRule(
        ruleFixture('While this model is leading a unit, weapons equipped by models in that unit have the [LETHAL HITS] ability.'),
        { origin: 'own', attached: true, keywords: [], unitKeywords: [], supportKeywords: [] },
      )
      expect(leading?.scope).toBe('attached')
      expect(activeCombatRules([leading!], {})[0]?.own).toBe(true)
    })
  })
  it('sums opposing modifiers before clamping the final skill', () => {
    const attack = buff('Improve the Ballistic Skill characteristic of ranged weapons equipped by models in this unit by 3.')
    const defence = buff('Each time a ranged attack targets this unit, worsen the Ballistic Skill characteristic of that attack by 1.', {
      name: 'Penalty',
    })
    expect(attackWith('ranged', [attack], weapons(), [defence])?.skill).toBe(2)
  })
  const exclusive =
    'Improve the Armour Penetration characteristic of melee weapons equipped by models in this unit by 1 (this is not cumulative with any other modifiers that improve Armour Penetration).'
  it('uses the stronger AP improvement when an effect cannot stack', () => {
    const other = buff('Improve the Armour Penetration characteristic of melee weapons equipped by models in this unit by 2.', {
      name: 'Other',
    })
    expect(attackWith('melee', [buff(exclusive), other])?.ap).toBe(-3)
  })
  it('does not stack an exclusive AP bonus with an already projected improvement', () => {
    const sheet = weapons()
    Object.assign(characteristic(sheet, 'AP', 1), { value: '-2', baseValue: '-1', modifiers: ['Other'] })
    expect(attackWith('melee', [buff(exclusive)], sheet)?.ap).toBe(-2)
  })
  it.each([
    ['applies a target-specific wound bonus to the matching named weapon', 'Vehicle', 1],
    ['keeps it off attacks against any other target', 'Infantry', undefined],
  ])('%s', (_, target, modifier) => {
    const active = [buff('Each time this model makes a ranged attack with its Rifle that targets a VEHICLE unit, add 1 to the Wound roll.')]
    const used = carried(weapons(), 'ranged')
    expect(combatRuleWeapons(weapons(), used, active, 'attacker', 'ranged', [target])[0]?.woundModifier).toBe(modifier)
  })
  const leadership = 'While this model is leading a unit, weapons equipped by models in that unit have the [LETHAL HITS] ability.'
  it.each([
    ['starts a supported attached leader effect active', 'attached', 1],
    ['does not assume an unattached leader is leading', 'unit', 0],
    ['does not assume a nearby unit is in range', 'nearby', 0],
  ] as const)('%s', (_, scope, choice) => expect(combatRuleDefault(ruleFixture(leadership, { scope }))).toBe(choice))
  it('starts single-model passive damage reduction active', () =>
    expect(
      combatRuleDefault(
        ruleFixture('Each time an attack is allocated to this model, subtract 1 from the Damage characteristic of that attack.', {
          scope: 'unit',
          models: 1,
        }),
      ),
    ).toBe(1))
  it('cannot activate unsupported extra clauses by default', () =>
    expect(combatRuleDefault(ruleFixture(`${leadership} Add D3 mortal wounds as well.`, { scope: 'attached' }))).toBe(0))
  const grant = 'Until the end of the phase, ranged weapons equipped by models in your unit have the **[IGNORES COVER]** ability.'
  it('separates a conditional bonus from the base effect', () => {
    const choices = combatRuleChoices(
      ruleFixture(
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
    expect(combatRuleChoices(ruleFixture(`${grant} In addition, each critical hit inflicts D3 mortal wounds.`))).toEqual([]))
  it('does not reapply an effect already in the evaluated profile', () =>
    expect(combatRuleChoices(ruleFixture(grant, { included: true }))).toEqual([]))
  it('keeps bearer-only defences off a multi-model unit', () =>
    expect(
      combatRuleChoices(
        ruleFixture('Each time an attack is allocated to this model, subtract 1 from the Damage characteristic of that attack.', {
          models: 5,
        }),
      ),
    ).toEqual([]))
  it('retains the phase of a defensive hit modifier', () =>
    expect(
      effectsOf('Until the end of the phase, each time an attack targets your unit, subtract 1 from the Hit roll.', { phases: ['melee'] }),
    ).toEqual([{ role: 'defender', phases: ['melee'], options: { hitModifier: -1 } }]))
  it('recognizes a nearby unit reroll while preserving its explicit scope', () =>
    expect(
      effectsOf(
        'While a friendly ARMY unit is within 6" of this model, each time a model in that unit makes a ranged attack, you can re-roll a Hit roll of 1.',
        { scope: 'nearby' },
      ),
    ).toEqual([{ role: 'attacker', phases: ['ranged'], options: { hitReroll: 'ones' } }]))
  it('feeds granted keywords through the existing weapon parser, in their phase alone', () => {
    expect(attackWith('ranged', [buff(grant)])?.ignoresCover).toBe(true)
    expect(attackWith('melee', [buff(grant)])?.ignoresCover).toBe(false)
  })
  it('does not duplicate a keyword the weapon already has', () => {
    const buffs = [buff(grant)]
    const once = combatRuleProfiles(weapons(), buffs, 'attacker')
    expect(combatWeapons(combatRuleProfiles(once, buffs, 'attacker'), [], 'ranged')[0]?.error).toBeNull()
  })
  it('modifies dice attacks without replacing them with a fixed count', () => {
    const active = inPlay({ ...rangedAttack, characteristic: { kind: 'attacks', add: 2 } })
    expect(attackWith('ranged', active)?.attacks).toEqual({ dice: 1, sides: 6, bonus: 2 })
  })
  it('does not apply another named weapon’s bonus', () => {
    const active = inPlay({ ...rangedAttack, weapon: 'Other gun', characteristic: { kind: 'attacks', add: 2 } })
    expect(attackWith('ranged', active)?.attacks.bonus).toBe(0)
  })
  it('applies defensive armour penetration only to the opponent’s attacks', () => {
    const effects = effectsOf(
      'Until the attacking unit has finished making its attacks, each time an attack targets your unit, worsen the Armour Penetration characteristic of that attack by 1.',
    )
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
    effects: [{ ...rangedDefence, options: { cover: true }, ...(ability ? { ability } : {}) }],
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
    const optics = inPlay({ ...rangedAttack, targetKeywords: ['Vehicle'], options: { singleRerolls: ['damage'] } })
    it('applies them against a target with the keyword', () =>
      expect(combatRuleOptions(optics, 'attacker', 'ranged', ['Vehicle']).singleRerolls).toEqual(['damage']))
    it('leaves them out against any other target', () =>
      expect(combatRuleOptions(optics, 'attacker', 'ranged', ['Infantry']).singleRerolls).toBeUndefined())
  })
  describe('a defender’s roll change against some attackers alone', () => {
    const wardings = inPlay({ ...rangedDefence, attackerKeywords: ['DAEMON'], options: { hitModifier: -1 } })
    it('applies it against an attacker with the keyword', () =>
      expect(combatRuleOptions(wardings, 'defender', 'ranged', ['Daemon']).hitModifier).toBe(-1))
    it('leaves it out against any other attacker', () =>
      expect(combatRuleOptions(wardings, 'defender', 'ranged', ['Infantry']).hitModifier).toBeUndefined())
  })
  it('stacks damage reduction from distinct rules', () => {
    const effects = [{ ...rangedDefence, damageReduction: 1 }]
    expect(
      combatRuleDefences(
        defender({ wounds: 5 }),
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
        { ...defender({ wounds: 5 }), feelNoPain: 4 },
        inPlay({ ...rangedDefence, feelNoPain: 5, damageReduction: 1 }, { ...rangedDefence, damageReduction: 1 }),
        'ranged',
      ),
    ).toMatchObject({ feelNoPain: 4, damageReduction: 1 }))
  // What a side's attack rolls take from its rules in a matchup against an INFANTRY unit.
  const hitBonus = { ...rangedAttack, options: { hitModifier: 1 } }
  it.each<[string, CombatRuleEffect, CombatRuleEffect['role']]>([
    ['the other side', hitBonus, 'defender'],
    ['a condition', { ...hitBonus, condition: 'stronger' }, 'attacker'],
    ['some weapons', { ...hitBonus, weapon: 'Rifle' }, 'attacker'],
    ['targets other than VEHICLES, which give only single-die re-rolls', { ...hitBonus, excludedTargetKeywords: ['Vehicle'] }, 'attacker'],
  ])('leaves out an effect for %s', (_, effect, role) =>
    expect(combatRuleOptions(inPlay(effect), role, 'ranged', ['Infantry'])).toEqual({}),
  )
  it.each<[string, CombatRuleEffect['options'][], CombatRuleEffect['role'], Partial<CombatOptions>]>([
    [
      'adds only the positive Wound modifiers for attacks that ignore the rest',
      [{ woundModifier: 1 }, { woundModifier: -1 }, { woundModifier: 1 }],
      'attacker',
      { woundModifier: 1, positiveWoundModifier: 2 },
    ],
    [
      'keeps the best re-roll of each roll',
      [
        { hitReroll: 'failed', woundReroll: 'ones' },
        { hitReroll: 'ones', woundReroll: 'failed' },
      ],
      'attacker',
      { hitReroll: 'failed', woundReroll: 'failed' },
    ],
    [
      'keeps the shortest range the attacker must be within',
      [{ targetableWithin: 18 }, { targetableWithin: 12 }, { targetableWithin: 24 }],
      'defender',
      { targetableWithin: 12 },
    ],
  ])('%s', (_, options, role, expected) =>
    expect(
      combatRuleOptions(inPlay(...options.map((each) => ({ role, phases: ['ranged' as const], options: each }))), role, 'ranged'),
    ).toMatchObject(expected),
  )
  it('gathers every single-die re-roll, the ones for some targets where the target matches', () =>
    expect(
      combatRuleOptions(
        inPlay(
          { ...rangedAttack, options: { singleRerolls: ['hit'] } },
          { ...rangedAttack, targetKeywords: ['Vehicle'], options: { singleRerolls: ['damage'] } },
          { ...rangedAttack, options: { singleRerolls: ['wound'] } },
        ),
        'attacker',
        'ranged',
        ['Vehicle'],
      ).singleRerolls,
    ).toEqual(['hit', 'damage', 'wound']))
})

describe('conditional support auras', () => {
  const description =
    'While a friendly ^^**ARMY^^** unit (excluding ^^**MONSTER**^^ and ^^**TITANIC^^** units) is within 6” of this model, each time a model in that unit makes an attack, if that model has the ^^**CULT^^** keyword or that enemy unit is the closest eligible target, that attack has the [SUSTAINED HITS 1] ability.'
  const aura = (keywords: string[]) => ruleFixture(description, { scope: 'nearby', keywords })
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
  it.each([
    ['keeps the stronger existing Sustained Hits value', ['strong', 'aura']],
    ['replaces a weaker Sustained Hits value without stacking', ['aura', 'strong']],
  ] as const)('%s', (_, [first, second]) => {
    const rules = {
      aura: [{ name: 'Aura', effects: combatRuleChoices(aura(['Army']))[0]!.effects }],
      strong: [{ name: 'Strong', effects: [{ ...rangedAttack, keyword: 'Sustained Hits 2' }] }],
    }
    expect(attackWith('ranged', rules[second], combatRuleProfiles(weapons(), rules[first], 'attacker'))?.sustained).toBe(2)
  })
})

describe('combat roles', () => {
  const unsupported = 'Weapons equipped by this unit have the [PRECISION] ability. These warriors are legends.'
  it('hides unsupported wording without requiring a classification', () =>
    expect(combatRuleAppliesTo(ruleFixture(unsupported), 'attacker')).toBe(false))
  it('keeps calculated offensive effects visible', () =>
    expect(combatRuleAppliesTo(ruleFixture('Weapons equipped by this unit have the [LETHAL HITS] ability.'), 'attacker')).toBe(true))
  it('keeps already applied profile changes visible', () =>
    expect(combatRuleAppliesTo(ruleFixture(unsupported, { included: true }), 'attacker')).toBe(true))
  it.each(['attacker', 'defender'] as const)('limits already applied defences to the defender when checking %s', (role) =>
    expect(combatRuleAppliesTo(ruleFixture('An unfamiliar defensive effect.', { appliedDefences: ['save'] }), role)).toBe(
      role === 'defender',
    ),
  )
  it.each([
    ['While this model is leading a unit, weapons equipped by models in that unit have the [LETHAL HITS] ability.', 'defender'],
    ['Each time an attack targets this unit, subtract 1 from the Hit roll, unless that unit is within 6".', 'attacker'],
    ['Each time an attack targets this unit, subtract 1 from the Hit roll, unless that unit is within 6".', 'defender'],
    ['Models in this unit have the Feel No Pain 5+ ability against mortal wounds and Psychic Attacks.', 'attacker'],
    ['At the end of your Command phase, this unit heals D3 wounds.', 'attacker'],
    ['At the end of your Command phase, this unit heals D3 wounds.', 'defender'],
  ] as const)('hides %s from the %s', (description, role) => expect(combatRuleAppliesTo(ruleFixture(description), role)).toBe(false))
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
      combatRuleAppliesTo(
        ruleFixture('Melee weapons equipped by this model have the [LETHAL HITS] ability.', { included: true }),
        'defender',
      ),
    ).toBe(false))
})

describe('conditional defence and triggered support', () => {
  it('limits conditional damage prevention to Psychic attacks and mortal wounds', () =>
    expect(
      effectsOf(
        'While a friendly ARMY unit is within 6" of the bearer, models in that unit have the Feel No Pain 5+ ability against mortal wounds and Psychic Attacks.',
        { scope: 'nearby' },
      ),
    ).toEqual([{ role: 'defender', phases: ['ranged', 'melee'], psychicFeelNoPain: 5, mortalFeelNoPain: 5 }]))
  it('keeps the destruction trigger and range explicit', () =>
    expect(
      combatRuleChoices(
        ruleFixture(
          'Each time this model destroys an enemy unit, select one other friendly CULT unit within 9" of it. Until the end of the phase, each time a model in that unit makes an attack, re‑roll a Wound roll of 1.',
          { scope: 'nearby' },
        ),
      )[0],
    ).toEqual({
      label: 'After Source destroys a unit · Within 9"',
      effects: [{ role: 'attacker', phases: ['ranged', 'melee'], options: { woundReroll: 'ones' } }],
    }))
  it('recognizes the alternate damage-reduction phrasing', () =>
    expect(effectsOf('Each time an attack is allocated to this model, subtract 1 from that attack’s Damage characteristic.')).toEqual([
      { role: 'defender', phases: ['ranged', 'melee'], damageReduction: 1 },
    ]))
})

it('keeps a passive reroll and its objective-dependent upgrade separate', () => {
  const passive = ruleFixture(
    'Each time a model in this unit makes an attack, re-roll a Wound roll of 1. If the target of that attack is an enemy unit within range of an objective marker, you can re-roll the Wound roll instead.',
  )
  expect([combatRuleDefault(passive), combatRuleChoices(passive).map((choice) => choice.effects[0]?.options?.woundReroll)]).toEqual([
    1,
    ['ones', 'failed'],
  ])
})

describe('Aspect Shrine tokens', () => {
  const tokens = ruleFixture(
    "Once per battle for each Aspect Shrine token this unit has, you can change the result of one Hit roll or one Wound roll made for a model in this unit (excluding **CHARACTER** models) to an unmodified 6.\n\n**Designer's Note:** Place an Aspect Shrine token next to the unit for each Aspect Shrine token it has, removing one each time this ability is used.",
    { models: 5 },
  )
  const spent = (sheet: Datasheet, choice: number, phase: 'ranged' | 'melee' = 'ranged') => {
    const active = withModelAttacks({ sheet, carriers: [], rules: [{ name: 'Buff', effects: combatRuleChoices(tokens)[choice]!.effects }] })
    const used = carried(sheet, phase)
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
  const stances = ruleFixture(
    'At the start of the battle round, you can select one of the Stances below. Until the end of the battle round, that Stance is active for your army, and all units from your army that have the Stances ability gain the relevant abilities shown below.\nGUARD STANCE\n■ Improve the Ballistic Skill characteristic of ranged weapons equipped by models in this unit by 1.\nSTRIKE STANCE\n■ Improve the Weapon Skill characteristic of melee weapons equipped by models in this unit by 1.\n■ Each time a model in this unit makes an attack, if this unit is within range of an objective marker, add 1 to the Wound roll.',
    { name: 'Stances' },
  )
  const grant = ruleFixture("The Guard Stance and Strike Stance are both active for the bearer's unit.", {
    name: 'Grant',
    scope: 'attached',
  })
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

describe('a weapon keyword granted beside one the catalogue credits', () => {
  const granted = (
    credited: { value: string; modifiers: string[] },
    grant: Partial<ActiveCombatRule>,
    effect: Partial<CombatRuleEffect>,
  ) => {
    const sheet = weapons()
    Object.assign(characteristic(sheet, 'Keywords'), credited)
    const rule = { name: 'Grant', ...grant, effects: [{ ...rangedAttack, ...effect }] }
    return characteristic(combatRuleProfiles(sheet, [rule], 'attacker'), 'Keywords').value
  }

  it('leaves one already given under the name the rule is credited to', () =>
    expect(
      granted(
        { value: 'Sustained Hits 1: non-Vehicle', modifiers: ['Upgrade'] },
        { appliedAs: ['Upgrade'] },
        { keyword: 'Sustained Hits 1', excludedTargetKeywords: ['Vehicle'] },
      ),
    ).toBe('Sustained Hits 1: non-Vehicle'))
  it('adds one it does not give, though it gives another under the same rule', () =>
    expect(granted({ value: 'Assault', modifiers: ['Grant'] }, {}, { keyword: 'Heavy' })).toBe('Assault, Heavy'))
})

// Two Detachments can each list a Stratagem of one name and cost, as two VS records.
it('chooses two same-named Stratagems of different VS records apart', () => {
  const first = ruleFixture('', {
    id: 'stratagem:a',
    name: 'Exit the Stage',
    source: '1 CP',
    scope: 'stratagem',
    vsDataId: 'aeldari.ghosts-of-the-webway.exit-the-stage',
    reading: recorded([{ label: 'Active', effects: [{ role: 'defender', phases: ['ranged'], invulnerable: 4 }] }], { roles: ['defender'] }),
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
    ['sets Damage to a roll', 'D', '1', 0, { set: D6 }, 'D6'],
    ['ignores a multiplier on a characteristic that is not rolled', 'S', '4', 1, { multiply: 2 }, '5'],
    ['multiplies a fixed Attacks', 'A', '3', 0, { multiply: 2 }, '6'],
    ['divides a fixed Damage, rounding up', 'D', '3', 0, { divide: 2 }, '2'],
    ['adds dice to a fixed Damage', 'D', '2', 0, { dice: [D3] }, 'D3+2'],
    ['adds dice of the same size together', 'A', 'D6', 0, { dice: [D6] }, '2D6'],
    // The weapon parser reads none of these, so the calculation refuses the weapon rather than approximate it.
    ['writes out dice of two sizes', 'D', 'D6', 0, { dice: [D3] }, 'D6+D3'],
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
    characteristic(sheet, 'Keywords').value = keywords
    const opposing = losses.map(([name, lostKeyword]) => ({
      name,
      effects: [{ ...rangedDefence, lostKeyword }],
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
  // As a battle frozen before choices held VS Data's typed range words it.
  it.each([
    ['1-3 wounds remaining', { min: 1, max: 3, only: true }],
    ['This model has 4–6 wounds remaining', { min: 4, max: 6, only: true }],
    ['10-12 wounds remaining', { min: 10, max: 12, only: true }],
    ['Damaged: 1-3 wounds remaining', null],
    ['1-3 wounds remaining while it is in cover', null],
  ])('reads a saved choice labelled "%s" as a range', (label, range) => expect(damageStateOf({ label })).toEqual(range))

  it('reads the range VS Data types for a choice, whatever its label prints', () =>
    expect(damageStateOf({ label: 'Damaged', woundsRemaining: { min: 1, max: 6, only: true } })).toEqual({ min: 1, max: 6, only: true }))

  it('leaves a range beside another condition to the player', () => {
    const beside = { label: 'Condition', woundsRemaining: { min: 1, max: 6 } }
    expect([damageStateOf(beside), choiceWoundsRemaining(beside)]).toEqual([null, { min: 1, max: 6 }])
  })

  const damaged = ruleFixture('', {
    id: 'damaged',
    reading: recorded(
      ['4-6 wounds remaining', '1-3 wounds remaining'].map((label) => ({
        label,
        effects: [{ ...rangedAttack, options: { hitModifier: -1 } }],
      })),
    ),
  })
  const other = ruleFixture('', { id: 'other', reading: recorded([], { roles: [] }) })
  const start = (models: number, damage: number, wounds?: number) =>
    combatDamageStateSelections([damaged, other], { models, damage, wounds })

  it('starts a lone model on the choice its wounds left fall in', () =>
    expect([start(1, 3, 7), start(1, 5, 7)]).toEqual([{ damaged: 1 }, { damaged: 2 }]))
  it('starts it on no choice while its wounds left fall in none', () => expect(start(1, 0, 7)).toEqual({ damaged: 0 }))
  it('keeps the default for a squad or a model whose wounds are unknown', () => expect([start(2, 3, 7), start(1, 3)]).toEqual([{}, {}]))
})

it('names the attached rules whose defences a unit already counts, from the rules asked about', () => {
  const ward = ruleFixture('', { id: 'ward', source: 'Leader', scope: 'attached', appliedDefences: ['save'] })
  const own = ruleFixture('', { id: 'own', source: 'Squad', appliedDefences: ['save'] })
  const plain = ruleFixture('', { id: 'plain', source: 'Ancient', scope: 'attached' })
  const elsewhere = ruleFixture('', { id: 'elsewhere', source: 'Captain', scope: 'attached', appliedDefences: ['toughness'] })
  expect(combatRuleSelections([ward, own, plain, elsewhere], {}).appliedDefenceSources([ward, own, plain])).toEqual(['Leader'])
})

describe('the weapons as the active rules leave them', () => {
  const sheet = weapons()
  const rule = (name: string, ...effects: CombatRuleEffect[]): ActiveCombatRule => ({ name, effects })
  type Pass = { target?: string[]; scoped?: boolean; from?: Datasheet }
  /** The ranged weapon after the attacker's rules, the first of the two passes `combatScenario` makes. */
  const ruled = (rules: ActiveCombatRule[], { target = [], scoped = false, from = sheet }: Pass = {}) =>
    combatRuleWeapons(from, carried(from, 'ranged'), rules, 'attacker', 'ranged', target, scoped)[0]!
  const vehicles = { targetKeywords: ['VEHICLE'] }

  it('adds every improvement to AP on a Critical Wound and nothing else to it', () => {
    const critical = { ...rangedAttack, condition: 'critical-wound' as const }
    const active = [
      rule('Rending', { ...critical, characteristic: { kind: 'armour-penetration', add: -1 } }),
      rule('Focus', { ...critical, characteristic: { kind: 'armour-penetration', add: -1 } }),
      rule('Brutal', { ...critical, characteristic: { kind: 'damage', add: 1 } }),
      rule('Piercing', { ...rangedAttack, characteristic: { kind: 'armour-penetration', add: -2 } }),
    ]
    expect(ruled(active).criticalAp).toBe(-2)
  })

  it.each([
    ['stronger', 'strongerWoundModifier'],
    ['not-stronger', 'notStrongerWoundModifier'],
    ['double-strength', 'doubleStrengthWoundModifier'],
  ] as const)('keeps a %s Wound modifier apart from the plain one and sums both sides of it', (condition, field) => {
    const both = { phases: ['ranged' as const], condition }
    const attacked = ruled([rule('Might', { ...both, role: 'attacker', options: { woundModifier: 1 } })], { scoped: true })
    expect([attacked[field], attacked.woundModifier]).toEqual([1, undefined])
    const defended = combatRuleWeapons(
      sheet,
      [{ weapon: attacked, count: 1, profile: sheet.profiles[0]! }],
      [rule('Bulk', { ...both, role: 'defender', options: { woundModifier: -1 } })],
      'defender',
      'ranged',
      ['Infantry'],
    )[0]!
    expect(defended[field]).toBe(0)
  })

  it.each([false, true])('keeps the lowest Critical Hit and Critical Wound of several rules (reversed: %s)', (reverse) => {
    const active = [
      rule('Keen', { ...rangedAttack, criticalHit: 5, criticalWound: 4 }),
      rule('Keener', { ...rangedAttack, criticalHit: 4, criticalWound: 5 }),
    ]
    if (reverse) active.reverse()
    expect(ruled(active)).toMatchObject({ criticalHit: 4, criticalWound: 4 })
  })

  it('puts a Critical that needs a successful roll in its own field', () => {
    const active = [
      rule('Precise', { ...rangedAttack, criticalHit: 5, criticalHitRequiresSuccess: true }),
      rule('Deadly', { ...rangedAttack, criticalWound: 4, criticalWoundRequiresSuccess: true }),
    ]
    const weapon = ruled(active)
    expect([weapon.criticalHit, weapon.successfulCriticalHit, weapon.criticalWound, weapon.successfulCriticalWound]).toEqual([
      undefined,
      5,
      6,
      4,
    ])
  })

  it.each([false, true])('keeps the better re-roll whichever rule comes first (reversed: %s)', (reverse) => {
    const active = [
      rule('Full', { ...rangedAttack, ...vehicles, damageReroll: 'any', options: { hitReroll: 'failed', woundReroll: 'failed' } }),
      rule('Ones', { ...rangedAttack, ...vehicles, damageReroll: 'ones', options: { hitReroll: 'ones', woundReroll: 'ones' } }),
    ]
    if (reverse) active.reverse()
    expect(ruled(active, { target: ['Vehicle'] })).toMatchObject({ hitReroll: 'failed', woundReroll: 'failed', damageReroll: 'any' })
  })

  it('sums the modifiers but counts only the bonuses as positive', () => {
    const active = [
      rule('Guided', { ...rangedAttack, ...vehicles, options: { hitModifier: 1, woundModifier: 1 } }),
      rule('Hindered', { ...rangedAttack, ...vehicles, options: { hitModifier: -1, woundModifier: -1 } }),
    ]
    expect(ruled(active, { target: ['Vehicle'] })).toMatchObject({
      hitModifier: 0,
      woundModifier: 0,
      positiveHitModifier: 1,
      positiveWoundModifier: 1,
    })
  })

  it.each<[string, Partial<CombatRuleEffect>, boolean, number | undefined]>([
    ['leaves an unscoped bonus to the whole attack', {}, false, undefined],
    ["puts an unscoped bonus on an attached member's own weapons", {}, true, 1],
    ['puts a bonus for a named weapon on it', { weapon: 'Rifle' }, false, 1],
    ['puts a bonus against all but some targets on the weapon', { excludedTargetKeywords: ['MONSTER'] }, false, 1],
  ])('%s', (_, scope, scoped, modifier) => {
    // The unit's own penalty to attacks against it never reaches its own attacks.
    const active = [
      rule('Aim', { ...rangedAttack, ...scope, options: { hitModifier: 1 } }),
      rule('Shroud', { ...rangedDefence, ...scope, options: { hitModifier: -1 } }),
    ]
    expect(ruled(active, { scoped, target: ['Infantry'] }).hitModifier).toBe(modifier)
  })

  it('carries the rolls a rule makes unmodified or always critical', () => {
    const active = [
      rule('Unerring', { ...rangedAttack, ignoreHitModifiers: true, ignoreWoundModifiers: true, ignoreSkillModifiers: true }),
      rule('Marked', { ...rangedAttack, allHitsCritical: true }),
    ]
    expect(ruled(active)).toMatchObject({
      ignoreHitModifiers: true,
      ignoreWoundModifiers: true,
      ignoreSkillModifiers: true,
      allHitsCritical: true,
    })
  })

  describe('an effect for weapons without an ability', () => {
    const lethal = { ...rangedAttack, keyword: 'Lethal Hits' }
    const unlethal = { ...rangedAttack, lacksWeaponKeyword: 'Lethal Hits', options: { hitReroll: 'ones' as const } }
    const printed = (keywords: string) => {
      const own = weapons()
      characteristic(own, 'Keywords').value = keywords
      return own
    }
    it.each<[string, ActiveCombatRule[], Datasheet]>([
      ['the weapon prints it', [rule('Steady', unlethal)], printed('Lethal Hits')],
      ['another rule gives it', [rule('Steady', unlethal), rule('Lethal', lethal)], sheet],
    ])('is left off when %s', (_, active, from) => expect(ruled(active, { from }).hitReroll).toBeUndefined())
    it.each<[string, ActiveCombatRule[], Datasheet, string[]]>([
      ['the same rule gives it', [rule('Steady', unlethal, lethal)], sheet, []],
      [
        'another rule gives another ability',
        [rule('Steady', unlethal), rule('Burst', { ...lethal, keyword: 'Sustained Hits 1' })],
        sheet,
        [],
      ],
      ['the weapon has it against other targets only', [rule('Steady', unlethal)], printed('Lethal Hits: non-Vehicle'), ['Vehicle']],
      ['another rule gives it in melee only', [rule('Steady', unlethal), rule('Lethal', { ...lethal, phases: ['melee'] })], sheet, []],
      ['another rule gives it on a condition', [rule('Steady', unlethal), rule('Lethal', { ...lethal, condition: 'stronger' })], sheet, []],
      [
        'another rule gives it to weapons with another ability',
        [rule('Steady', unlethal), rule('Lethal', { ...lethal, requiresWeaponKeyword: 'Assault' })],
        sheet,
        [],
      ],
      [
        'another rule gives it to weapons without another ability',
        [rule('Steady', unlethal), rule('Lethal', { ...lethal, lacksWeaponKeyword: 'Torrent' })],
        sheet,
        [],
      ],
    ])('still applies when %s', (_, active, from, target) => expect(ruled(active, { from, target }).hitReroll).toBe('ones'))
  })
})
