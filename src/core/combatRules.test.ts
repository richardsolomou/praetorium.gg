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
  combatRuleKey,
  combatRuleOptionPicks,
  combatRuleAppliesTo,
  combatRuleDefences,
  combatRuleMortalSources,
  combatRuleNotCalculated,
  combatRuleOptions,
  combatRuleProfiles,
  combatRuleWeapons,
  withModelAttacks,
  withCombatChoiceAllowances,
  withBattlePicks,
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

const rangedAttack = { role: 'attacker' as const, phases: ['ranged' as const] }
const rangedDefence = { role: 'defender' as const, phases: ['ranged' as const] }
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
const meleeAttack = { ...rangedAttack, phases: ['melee'] as CombatPhase[] }
const bothAttacks = { ...rangedAttack, phases: ['ranged', 'melee'] as CombatPhase[] }
const bothDefences = { ...rangedDefence, phases: bothAttacks.phases }
const buff = (effect: CombatRuleEffect, name = 'Buff'): ActiveCombatRule => ({ name, effects: [effect] })
const defender = (group: Partial<CombatTargetGroup> = {}): CombatInput['target'] => ({
  groups: [{ models: 1, toughness: 4, save: 3, invulnerable: null, wounds: 1, ...group }],
  feelNoPain: null,
})
const inPlay = (...effects: ActiveCombatRule['effects']): ActiveCombatRule[] => [{ name: 'Rule', effects }]

it('starts on a recorded option by its ID after the menu label changes', () => {
  const ruleRecord = 'ability:example.protections'
  const effect = { ...rangedDefence, options: { hitModifier: -1 } }
  const rule = ruleFixture('', {
    name: 'Protections',
    choiceRuleRecord: ruleRecord,
    reading: recorded([{ label: 'NEW LABEL', option: 'NEW LABEL', optionId: 'ward', effects: [effect] }]),
  })
  const [picked] = withBattlePicks(
    [rule],
    [{ rule: rule.name, ruleRecord, options: ['Old label'], selections: [{ label: 'Old label', optionId: 'ward', ruleRecord }] }],
  )
  expect(picked?.battlePick).toMatchObject({ options: ['New Label'], effects: [effect] })
})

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

it('reaches either a linked weapon in all its modes or the one mode it names', () => {
  const sheet = weapons()
  const blade = sheet.profiles[1]!
  sheet.profiles = [
    { ...blade, id: 'strike', name: '➤ Arc blade - strike', equipmentName: 'Arc blade' },
    { ...blade, id: 'sweep', name: '➤ Arc blade - sweep', equipmentName: 'Arc blade' },
    { ...blade, id: 'other', name: 'Arc blade relic', equipmentName: 'Relic' },
  ]
  const attacks = (scope: Partial<CombatRuleEffect>) =>
    combatRuleProfiles(sheet, inPlay({ ...meleeAttack, characteristic: { kind: 'attacks', add: 1 }, ...scope }), 'attacker').profiles.map(
      (profile) => profile.values.find(({ name }) => name === 'A')?.value,
    )
  expect(attacks({ weapon: 'Arc blade' })).toEqual(['4', '4', '3'])
  expect(attacks({ weapon: 'Arc blade – strike' })).toEqual(['4', '3', '3'])
  expect(attacks({ excludedWeapons: ['Arc blade'] })).toEqual(['3', '3', '4'])
  expect(attacks({ excludedWeapons: ['Arc blade - strike'] })).toEqual(['3', '4', '4'])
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

it('keeps saved pairs at their numbers and applies the third option only with an allowance', () => {
  const blessing = (option: string, keyword: string) => ({ label: option, option, effects: [{ ...rangedAttack, keyword }] })
  const blessings = ruleFixture('', {
    choiceRuleRecord: 'ability:test.blessings',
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
  ])
  const savedPair = combatRuleSelections([blessings], { [blessings.id]: 5 })
  expect(savedPair.active([blessings])[0]?.effects).toEqual(choices[4]?.effects)
  const savedTriple = combatRuleSelections([blessings], { [blessings.id]: 7 })
  expect(savedTriple.choices[combatRuleKey(blessings)]).toBe(0)
  expect(savedTriple.active([blessings])).toEqual([])
  const [allowed] = withCombatChoiceAllowances(
    [blessings],
    [
      { options: 'Blessings', limit: 3, rules: [], targets: [{ rule: 'Other spelling', ruleRecord: 'ability:test.blessings' }] },
      { options: 'Blessings', extra: 2, rules: [], targets: [{ rule: blessings.name, ruleRecord: 'ability:other.blessings' }] },
    ],
  )
  expect(combatRuleChoices(allowed!).slice(0, 6)).toEqual(choices)
  const restored = combatRuleSelections([allowed!], { [blessings.id]: 7 })
  expect(restored.active([allowed!])[0]?.effects).toEqual([
    { ...rangedAttack, keyword: 'Sustained Hits 1' },
    { ...rangedAttack, keyword: 'Lethal Hits' },
    { ...rangedAttack, keyword: 'Devastating Wounds' },
  ])
  expect(combatRuleOptionPicks(blessings)?.[5 - 1]).toEqual([0, 2])
})

it.each(['Take Cover!', 'Cover ready!'])('keeps the accompanying Order active when it displays as %s', (label) => {
  const typed = label !== 'Take Cover!'
  const ruleRecord = 'ability:astra-militarum.voice-of-command'
  const orders = ruleFixture('', {
    name: 'Voice of Command',
    vsDataId: 'astra-militarum.voice-of-command',
    reading: recorded([
      { label: 'Take Aim!', option: 'Take Aim!', effects: [{ ...rangedAttack, keyword: 'Heavy' }] },
      {
        label,
        option: label,
        ...(typed ? { optionId: 'take-cover', optionRuleRecord: ruleRecord } : {}),
        effects: [{ ...rangedDefence, improveSave: { by: 1, best: 3 } }],
      },
    ]),
  })
  const target = { rule: orders.name, ruleRecord }
  const [allowed] = withCombatChoiceAllowances(
    [orders],
    [
      { options: 'Orders', extra: 1, rules: [], targets: [target] },
      {
        options: 'Orders',
        also: 'Take Cover!',
        rules: [],
        targets: [target],
        ...(typed ? { menuTargets: [{ ruleRecord, alsoOption: { ruleRecord, optionId: 'take-cover', label: 'Take Cover!' } }] } : {}),
      },
    ],
  )
  const choices = combatRuleChoices(allowed!)
  expect(choices.map((choice) => choice.label)).toEqual(['Take Aim!', label, `Take Aim! and ${label}`])
  expect(choices.map(({ effects }) => effects.length)).toEqual([2, 1, 2])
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
    const active = [buff({ ...rangedAttack, requiresWeaponKeyword: 'Rapid Fire', characteristic: { kind: 'attacks', add: 1 } })]
    expect(combatRuleProfiles(sheet, active, 'attacker').profiles.map((profile) => profile.values[0]!.value)).toEqual(['2', '1'])
  })
  it.each([
    [5, 4],
    [3, 3],
    [2, 2],
  ])('improve a %i+ Save to %i+ but never past 3+', (save, improved) => {
    const target = defender({ toughness: 3, save })
    const cover = buff({ ...bothDefences, improveSave: { by: 1, best: 3 } })
    expect(combatRuleDefences(target, [cover], 'ranged').groups[0]!.save).toBe(improved)
  })
})

describe('combat rule effects', () => {
  it('applies an incoming damage replacement to the attacking weapons, not those of its own unit', () => {
    const defensive = buff({ ...bothDefences, characteristic: { kind: 'damage', set: 1 } })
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
    const feelNoPain = { ...bothDefences, feelNoPain: 5 }
    const rule = ruleFixture('', {
      appliedDefences: ['toughness'],
      reading: recorded([{ label: 'Active', effects: [{ ...bothDefences, toughness: 1, lasts: 'phase' }, feelNoPain] }]),
    })
    expect(combatRuleChoices(rule)[0]?.effects).toEqual([feelNoPain])
  })
  it('keeps the standing copy of a defence outside its chosen phase', () => {
    const ward = { ...bothDefences, feelNoPain: 5 } as const
    const rule = ruleFixture('', {
      reading: recorded([
        { label: 'Standing', effects: [ward] },
        {
          label: 'Activated',
          effects: [
            { ...ward, lasts: 'phase' },
            { ...bothDefences, damageReduction: 1 },
          ],
          lasts: 'phase',
        },
      ]),
    })
    expect(combatRuleChoices(rule)[1]?.usedIn).toEqual({ phase: 'melee', otherwise: [ward] })
  })
  it('keeps random Sustained Hits when a weaker fixed grant is added', () => {
    const sheet = weapons()
    characteristic(sheet, 'Keywords').value = 'Sustained Hits D3'
    const active = [buff({ ...rangedAttack, keyword: 'SUSTAINED HITS 1' })]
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
    const active = [buff({ ...meleeAttack, condition: 'not-stronger', options: { woundModifier: 1 } })]
    expect(
      (['ranged', 'melee'] as const).map(
        (phase) => combatRuleWeapons(sheet, carried(sheet, phase), active, 'attacker', phase, [])[0]?.notStrongerWoundModifier,
      ),
    ).toEqual([undefined, 1])
  })
  const rifle = { ...rangedAttack, weapon: 'Rifle' }
  const weaponReplacement: ActiveCombatRule = {
    name: 'Rifle upgrade',
    effects: [
      { ...rifle, characteristic: { kind: 'damage', set: 3 } },
      { ...rifle, keyword: 'ANTI-INFANTRY 5+' },
      { ...rifle, keyword: 'DEVASTATING WOUNDS' },
    ],
  }
  const existingAbilityUpgrade: ActiveCombatRule = {
    name: 'Weapon upgrade',
    effects: [
      { ...rangedAttack, keyword: 'SUSTAINED HITS 1' },
      { ...rangedAttack, requiresWeaponKeyword: 'SUSTAINED HITS 1', criticalHit: 5 },
    ],
  }
  it.each(['Infantry', 'Vehicle'])('applies a named weapon replacement with target-specific Anti against %s', (target) => {
    const sheet = weapons()
    sheet.profiles[0]!.name = 'The Rifle'
    sheet.profiles.push({ ...sheet.profiles[0]!, id: 'other', name: 'Sidearm' })
    const active = [weaponReplacement]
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
    const buffs = [weaponReplacement, buff({ ...rangedAttack, characteristic: { kind: 'damage', add: 1 } }, 'Bonus')]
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
    const active = [existingAbilityUpgrade]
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
    const active = [existingAbilityUpgrade, buff({ ...rangedAttack, keyword: 'SUSTAINED HITS 2' }, 'Aura')]
    const used = carried(combatRuleProfiles(sheet, active, 'attacker'), 'ranged')
    expect(combatRuleWeapons(sheet, used, active, 'attacker', 'ranged', [])[0]).toMatchObject({ sustained: 2, criticalHit: 5 })
  })
  it('does not apply a ranged existing-ability upgrade in melee', () => {
    const sheet = weapons()
    const active = [existingAbilityUpgrade]
    const used = carried(combatRuleProfiles(sheet, active, 'attacker'), 'melee')
    expect(combatRuleWeapons(sheet, used, active, 'attacker', 'melee', [])[0]).toMatchObject({ sustained: 0 })
    expect(combatRuleWeapons(sheet, used, active, 'attacker', 'melee', [])[0]?.criticalHit).toBeUndefined()
  })
  it('does not mistake the opposing aura for an already applied friendly aura with the same name', () => {
    const active: ActiveCombatRule = {
      name: 'Buff',
      effects: [
        { ...bothAttacks, characteristic: { kind: 'armour-penetration', add: -1 } },
        { ...bothDefences, characteristic: { kind: 'armour-penetration', add: 1 } },
      ],
    }
    const sheet = weapons()
    Object.assign(characteristic(sheet, 'AP'), { value: '-2', baseValue: '-1', modifiers: ['Buff'] })
    expect(attackWith('ranged', [active], sheet, [active])?.ap).toBe(-1)
  })
  it('counts shared copies of one recorded ability once on a recipient', () => {
    const effect = { ...rangedAttack, characteristic: { kind: 'strength', add: 1 } } as const
    const copy = (ownerPick: number) =>
      ruleFixture('', {
        id: `copy-${ownerPick}`,
        name: 'Shared aura',
        source: 'Squad',
        ownerPick,
        choiceRuleRecord: 'ability:squad.shared-aura',
        reading: recorded([], { compiled: { defaultChoice: 1, choices: [{ label: 'Active', effects: [effect] }] } }),
      })
    expect(attackWith('ranged', activeCombatRules([copy(0), copy(1)], {}))?.strength).toBe(5)
  })

  it('only spends the credit for the rule already printed, even when two rules share a name', () => {
    const sheet = weapons()
    Object.assign(characteristic(sheet, 'S'), {
      value: '5',
      baseValue: '4',
      modifiers: ['Relic'],
      modifierRecords: ['ability:first.relic'],
    })
    const effect = { ...rangedAttack, characteristic: { kind: 'strength', add: 1 } } as const
    const relic = (record: string) =>
      ruleFixture('', {
        id: record,
        name: 'Relic',
        choiceRuleRecord: record,
        reading: recorded([], { compiled: { defaultChoice: 1, choices: [{ label: 'Active', effects: [effect] }] } }),
      })
    const rules = activeCombatRules([relic('ability:first.relic'), relic('ability:second.relic')], {})
    expect(attackWith('ranged', rules, sheet)?.strength).toBe(6)

    delete characteristic(sheet, 'S').modifierRecords
    expect(attackWith('ranged', rules, sheet)?.strength).toBe(5)
  })

  it.each<[string, string, Partial<ActiveCombatRule>]>([
    ['to an enhancement', 'Murdermind', { name: 'Cold Fervour', appliedAs: ['Cursed Legion', 'Murdermind'] }],
    ['under another case', 'Relic shield', { name: 'Relic Shield' }],
  ])('does not reapply a rule the catalogue credits %s', (_, credit, rule) => {
    const sheet = weapons()
    Object.assign(characteristic(sheet, 'S', 1), { value: '6', baseValue: '4', modifiers: [credit] })
    const active = { ...buff({ ...bothAttacks, characteristic: { kind: 'strength', add: 2 } }), ...rule }
    expect(attackWith('melee', [active], sheet)?.strength).toBe(6)
  })
  describe("a change the catalogue credits to the unit's name", () => {
    const pierce = { ...meleeAttack, characteristic: { kind: 'armour-penetration', add: -1 } } satisfies CombatRuleEffect
    const strengthen = { ...meleeAttack, characteristic: { kind: 'strength', add: 1 } } satisfies CombatRuleEffect
    const sustain = { ...meleeAttack, keyword: 'SUSTAINED HITS 2' }
    const own = (name: string, effect: CombatRuleEffect): ActiveCombatRule => ({
      ...buff(effect, name),
      source: 'Unit',
      own: true,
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
      const named = buff(strengthen, 'Named')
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
      // A leading ability starts on, as its record reads it while the leader leads.
      const choices = [{ label: 'Rule', effects: [{ ...rangedAttack, keyword: 'Lethal Hits' }] }]
      const lethal = recorded(choices, { compiled: { choices, defaultChoice: 1 } })
      const leading = judgedCombatRule(
        ruleFixture(''),
        { origin: 'own', attached: true, keywords: [], unitKeywords: [], supportKeywords: [] },
        { judging: { target: null, leading: true }, readingFor: () => lethal },
      )
      expect(leading?.scope).toBe('attached')
      expect(activeCombatRules([leading!], {})[0]?.own).toBe(true)
    })
  })
  it('sums opposing modifiers before clamping the final skill', () => {
    const attack = buff({ ...rangedAttack, characteristic: { kind: 'ballistic-skill', add: -3 } })
    const defence = buff({ ...rangedDefence, characteristic: { kind: 'ballistic-skill', add: 1 } }, 'Penalty')
    expect(attackWith('ranged', [attack], weapons(), [defence])?.skill).toBe(2)
  })
  const exclusive = buff({ ...meleeAttack, characteristic: { kind: 'armour-penetration', nonCumulative: true, add: -1 } })
  it('uses the stronger AP improvement when an effect cannot stack', () => {
    const other = buff({ ...meleeAttack, characteristic: { kind: 'armour-penetration', add: -2 } }, 'Other')
    expect(attackWith('melee', [exclusive, other])?.ap).toBe(-3)
  })
  it('does not stack an exclusive AP bonus with an already projected improvement', () => {
    const sheet = weapons()
    Object.assign(characteristic(sheet, 'AP', 1), { value: '-2', baseValue: '-1', modifiers: ['Other'] })
    expect(attackWith('melee', [exclusive], sheet)?.ap).toBe(-2)
  })
  it.each([
    ['applies a target-specific wound bonus to the matching named weapon', 'Vehicle', 1],
    ['keeps it off attacks against any other target', 'Infantry', undefined],
  ])('%s', (_, target, modifier) => {
    const active = inPlay({ ...rangedAttack, targetKeywords: ['Vehicle'], weapon: 'Rifle', options: { woundModifier: 1 } })
    expect(combatRuleWeapons(weapons(), carried(weapons(), 'ranged'), active, 'attacker', 'ranged', [target])[0]?.woundModifier).toBe(
      modifier,
    )
  })

  const cover = inPlay({ ...rangedAttack, keyword: 'Ignores Cover' })
  it('feeds granted keywords through the existing weapon parser, in their phase alone', () => {
    expect(attackWith('ranged', cover)?.ignoresCover).toBe(true)
    expect(attackWith('melee', cover)?.ignoresCover).toBe(false)
  })
  it('does not duplicate a keyword the weapon already has', () => {
    const once = combatRuleProfiles(weapons(), cover, 'attacker')
    expect(combatWeapons(combatRuleProfiles(once, cover, 'attacker'), [], 'ranged')[0]?.error).toBeNull()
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
    const active = inPlay({ ...rangedDefence, characteristic: { kind: 'armour-penetration', add: 1 } })
    expect(combatWeapons(combatRuleProfiles(weapons(), active, 'defender'), [], 'ranged')[0]?.weapon?.ap).toBe(0)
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
  const coverRule = (name: string, ability?: string, from?: string) => ({
    name,
    effects: [
      {
        ...rangedDefence,
        options: { cover: true },
        ...(ability ? { ability } : {}),
        ...(from ? { coverFrom: { kind: 'core-ability' as const, id: from } } : {}),
      },
    ],
  })
  it.each([
    ['the Stealth ability', coverRule('Stealth'), true],
    ['a rule that gives Stealth', coverRule('Shrouded', 'Stealth'), true],
    ['any other cover', coverRule('Smoke'), undefined],
    ['the core ability by its ID, whatever name it shows', { ...coverRule('Veiled'), coreAbility: 'stealth' }, true],
    ['an effect that names Stealth by its ID, whatever its label', coverRule('Smoke', 'Veiled', 'stealth'), true],
    ['an effect that names another core ability under a Stealth label', coverRule('Stealth', 'Stealth', 'hover'), undefined],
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

describe('combat roles', () => {
  it('keeps already applied profile changes visible for their recorded role', () => {
    const rule = ruleFixture('', { included: true, reading: recorded([], { compiled: null }) })
    expect(combatRuleAppliesTo(rule, 'attacker')).toBe(true)
    expect(combatRuleAppliesTo(rule, 'defender')).toBe(false)
  })

  it.each(['attacker', 'defender'] as const)('limits already applied defences to the defender when checking %s', (role) =>
    expect(combatRuleAppliesTo(ruleFixture('', { appliedDefences: ['save'] }), role)).toBe(role === 'defender'),
  )
})

it('applies a typed roll changed to six only for the models the effect reaches', () => {
  const projected = (keywords: string[]) =>
    withModelAttacks({
      sheet: { ...weapons(), keywords },
      carriers: [],
      rules: inPlay({ ...rangedAttack, unmodifiedSix: 'wound', excludedModelKeywords: ['Character'] }),
    })
  const roll = (keywords: string[]) => {
    const { sheet, rules } = projected(keywords)
    return combatRuleWeapons(sheet, carried(sheet, 'ranged'), rules, 'attacker', 'ranged', [])[0]?.unmodifiedSix
  }
  expect([roll(['Infantry']), roll(['Infantry', 'Character'])]).toEqual(['wound', undefined])
})

describe('typed mortal wound effects', () => {
  const outcome = { min: 5, max: 6, damage: D3 }
  const tracked: NonNullable<CombatRuleEffect['mortalWounds']> = { timing: 'after', rolls: 1, outcomes: [outcome] }
  const cannon = inPlay({ ...rangedAttack, targetKeywords: ['Vehicle'], weapon: 'Arc cannon', mortalWounds: tracked })
  const weaponsFiring = [{ profile: { name: 'Arc cannon' } }]
  const read = (phase: CombatPhase, targets: string[], weaponsUsed = weaponsFiring) =>
    combatRuleMortalSources(cannon, phase, targets, weaponsUsed, 3).map(({ ability: source }) => source)

  it('only adds the effect in its phase, against its target and while its weapon is firing', () => {
    expect(read('ranged', ['Vehicle'])).toEqual([tracked])
    expect(read('melee', ['Vehicle'])).toEqual([])
    expect(read('ranged', ['Infantry'])).toEqual([])
    expect(read('ranged', ['Vehicle'], [{ profile: { name: 'Other cannon' } }])).toEqual([])
  })

  it('shares a mortal pool with copies of the same owned rule and keeps namesakes separate', () => {
    const effect = { ...rangedAttack, mortalWounds: tracked }
    const own = (record: string, ownerPick: number, name = 'Barrage'): ActiveCombatRule => ({
      name,
      choiceRuleRecord: record,
      ownerPick,
      effects: [effect],
    })
    const records = [own('ability:squad.barrage', 0), own('ability:leader.barrage', 1)]
    const pools = (rules: ActiveCombatRule[]) => combatRuleMortalSources(rules, 'ranged', [], [], 3).map(({ pool }) => pool)
    const resolved = pools(records)
    expect(new Set(resolved).size).toBe(2)
    expect(pools([own('ability:leader.barrage', 2)])[0]).not.toBe(resolved[1])
    expect(pools([own('ability:leader.barrage', 1, 'Renamed Barrage')])).toEqual([resolved[1]])
  })

  it('counts rolls by surviving models or by Toughness and preserves the cap', () => {
    const from = (mortalWounds: NonNullable<CombatRuleEffect['mortalWounds']>) =>
      combatRuleMortalSources(inPlay({ ...rangedAttack, mortalWounds }), 'ranged', [], [], 3, 10)[0]?.ability
    expect(from({ ...tracked, perModel: true })?.rolls).toBe(3)
    expect(from({ ...tracked, perToughness: true, limit: 6 })).toMatchObject({ rolls: 10, limit: 6 })
  })
})

describe('a rule that makes two options of another active together', () => {
  const guard = { ...rangedAttack, characteristic: { kind: 'ballistic-skill', add: -1 } } as const
  const strike = { role: 'attacker', phases: ['melee'], characteristic: { kind: 'weapon-skill', add: -1 } } satisfies CombatRuleEffect
  const woundBonus = { ...bothAttacks, options: { woundModifier: 1 } }
  const stances = ruleFixture('', {
    name: 'Stances',
    reading: recorded([
      { label: 'Guard Stance', option: 'Guard Stance', effects: [guard] },
      { label: 'Strike Stance', option: 'Strike Stance', effects: [strike] },
      { label: 'Strike Stance · Within range of an objective marker', option: 'Strike Stance', effects: [strike, woundBonus] },
    ]),
  })
  const grant = ruleFixture('', {
    id: 'grant',
    name: 'Grant',
    scope: 'attached',
    reading: recorded([], {
      compiled: {
        defaultChoice: 1,
        choices: [
          { label: 'Active', effects: [{ role: 'attacker', phases: ['ranged', 'melee'], activates: ['Guard Stance', 'Strike Stance'] }] },
        ],
      },
    }),
  })
  const stanceEffects = (choices: Record<string, number>) =>
    activeCombatRules([stances, grant], choices).find((active) => active.name === 'Stances')?.effects

  it('applies both while the round selects neither', () => expect(stanceEffects({})).toEqual([guard, strike]))

  it('applies both under the condition the selected option states', () =>
    expect(stanceEffects({ 'Source:Stances': 3 })).toEqual([
      guard,
      strike,
      { role: 'attacker', phases: ['ranged', 'melee'], options: { woundModifier: 1 } },
    ]))
})

it('keeps the stronger of two Anti rolls against the same targets on a linked profile', () => {
  const sheet = weapons()
  sheet.profiles[0]!.withAbilities = ['unit.venom']
  characteristic(sheet, 'Keywords').value = 'Anti-Infantry 2+, Anti-Infantry 3+, Anti-Monster 4+'
  const grant = { name: 'Venom', effects: [{ ...rangedAttack, keyword: 'Anti-Infantry 3+' }] }
  expect(characteristic(combatRuleProfiles(sheet, [grant], 'attacker'), 'Keywords').value).toBe('Anti-Infantry 2+, Anti-Monster 4+')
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
  it('uses the new occurrence when a weapon ability replaces its printed value', () => {
    const sheet = weapons()
    characteristic(sheet, 'Keywords').value = 'Heavy, Sustained Hits 1'
    const replacement = inPlay({ ...rangedAttack, lostKeyword: 'Sustained Hits 1', keyword: 'Sustained Hits 3' })
    expect(attackWith('ranged', replacement, sheet)?.sustained).toBe(3)
    expect(characteristic(combatRuleProfiles(sheet, replacement, 'attacker'), 'Keywords').value).toBe('Heavy, Sustained Hits 3')
  })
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
