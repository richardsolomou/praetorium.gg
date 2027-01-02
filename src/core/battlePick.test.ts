import { describe, expect, it } from 'vitest'
import { battleChoices } from './battleChoices'
import {
  BATTLE_PICK,
  type CombatRule,
  type CombatRuleChoice,
  type CombatRuleEffect,
  type RecordedCombatPick,
  combatRuleSelections,
  withBattlePicks,
} from './combatRules'

const gives = (keyword: string): CombatRuleEffect => ({ role: 'attacker', phases: ['ranged'], keyword })
const state = (option: string, keyword: string, extra: Partial<CombatRuleChoice> = {}): CombatRuleChoice => ({
  label: option,
  option,
  effects: [gives(keyword)],
  armyWide: true,
  ...extra,
})
const rule = (name: string, choices: CombatRuleChoice[], over: Partial<CombatRule> = {}): CombatRule => ({
  id: name,
  name,
  source: 'Army',
  scope: 'unit',
  description: '',
  keywords: ['Infantry', 'Battleline'],
  reading: { compiled: { choices, defaultChoice: 0 }, legacy: [], legacyDefault: 0, roles: ['attacker'] },
  ...over,
})
const doctrina = rule('Doctrina Imperatives', [
  state('PROTECTOR IMPERATIVE', 'Heavy'),
  state('CONQUEROR IMPERATIVE', 'Assault'),
  state('CONQUEROR IMPERATIVE', 'Assault', {
    label: 'CONQUEROR IMPERATIVE · For BATTLELINE',
    effects: [gives('Assault'), gives('Lance')],
    units: { keywords: ['Battleline'] },
  }),
])
/** The keywords the unit's active rules give it, each rule on the player's choice for it, or where it starts. */
const active = (rules: CombatRule[], picks?: Record<string, string[]>, selections: Record<string, number> = {}) => {
  const ruled = withBattlePicks(
    rules,
    Object.entries(picks ?? {}).map(([name, options]) => ({ rule: name, options })),
  )
  return combatRuleSelections(ruled, selections)
    .active(ruled)
    .flatMap(({ effects }) => effects.flatMap(({ keyword }) => keyword ?? []))
}

it('activates the options of the stated menu alone when two menus have the same names', () => {
  const target = rule('Imperatives', [state('Conqueror', 'Assault'), state('Protector', 'Heavy')], { vsDataId: 'test.target' })
  const namesake = rule('Imperatives', [state('Conqueror', 'Lance'), state('Protector', 'Sustained Hits 1')], {
    vsDataId: 'test.namesake',
  })
  const giver = rule('Activate both', [], { choiceTargets: [{ rule: target.name, ruleRecord: 'ability:test.target' }] })
  giver.reading!.compiled = {
    defaultChoice: 1,
    choices: [{ label: 'Always', effects: [{ role: 'attacker', phases: ['ranged'], activates: ['Conqueror', 'Protector'] }] }],
  }
  expect(battleChoices([target, namesake, giver]).map(({ together }) => together?.labels)).toEqual([['Conqueror', 'Protector'], undefined])
  expect(active([target, namesake, giver])).toEqual(['Assault', 'Heavy'])
})

describe('a rule whose options a battle recorded', () => {
  it('starts a dependent switch on only for the unit’s recorded option and keeps manual overrides', () => {
    const required = { label: 'New stance', ruleRecord: 'ability:test.stances', optionId: 'first' }
    const dependent = rule('Extra range', [{ label: 'Additional effect', effects: [gives('Assault')] }], {
      requiresOption: required,
    })
    const renamed = {
      rule: 'Stances',
      ruleRecord: required.ruleRecord,
      options: ['Old stance'],
      selections: [{ ...required, label: 'Old stance' }],
    }
    const selected = (pick: RecordedCombatPick | undefined, override?: number) => {
      const read = withBattlePicks([dependent], pick ? [pick] : undefined)
      const current = combatRuleSelections(read, override === undefined ? {} : { [dependent.id]: override })
      return current.active(read).flatMap(({ effects }) => effects)
    }
    expect(selected(renamed)).toEqual([gives('Assault')])
    expect(selected(renamed, 0)).toEqual([])
    expect(selected(undefined)).toEqual([])
    expect(selected(undefined, 1)).toEqual([gives('Assault')])
    expect(selected({ ...renamed, selections: [{ ...required, optionId: 'other' }] })).toEqual([])
    expect(selected({ ...renamed, ruleRecord: 'ability:test.namesake' })).toEqual([])
    expect(selected({ rule: renamed.rule, ruleRecord: required.ruleRecord, options: [required.label] })).toEqual([])
  })

  it('starts on the option recorded, and stays off without one', () =>
    expect([active([doctrina], { 'Doctrina Imperatives': ['Protector Imperative'] }), active([doctrina])]).toEqual([['Heavy'], []]))

  it('applies several recorded options together', () =>
    expect(active([doctrina], { 'Doctrina Imperatives': ['Protector Imperative', 'Conqueror Imperative'] })).toEqual([
      'Heavy',
      'Assault',
      'Lance',
    ]))

  it('gives way to the player’s own choice', () => {
    const picks = { 'Doctrina Imperatives': ['Protector Imperative'] }
    expect([
      active([doctrina], picks, { 'Doctrina Imperatives': 0 }),
      active([doctrina], picks, { 'Doctrina Imperatives': 2 }),
      active([doctrina], picks, { 'Doctrina Imperatives': BATTLE_PICK }),
    ]).toEqual([[], ['Assault'], ['Heavy']])
  })

  it('leaves an option off whose condition the battle doesn’t record', () => {
    const vows = rule('Templar Vows', [
      state('Abhor the Witch', 'Precision'),
      state('Accept Any Challenge', 'Lance', { label: 'Accept Any Challenge · Charged this turn' }),
    ])
    expect(active([vows], { 'Templar Vows': ['Accept Any Challenge'] })).toEqual([])
  })

  it('applies an option the simulator offers no choice for, as Devastator Doctrine’s [ASSAULT]', () => {
    const shown = { choices: [state('Devastator Doctrine', 'Assault')], defaultChoice: 0 }
    const doctrines = rule('Combat Doctrines', [])
    const read = { ...doctrines, reading: { ...doctrines.reading!, shown } }
    expect(active([read], { 'Combat Doctrines': ['Devastator Doctrine'] })).toEqual(['Assault'])
  })

  it('holds each option once where another active rule gives both', () => {
    const both: CombatRuleChoice = {
      label: 'Active',
      effects: [{ role: 'attacker', phases: ['ranged'], activates: ['Protector Imperative', 'Conqueror Imperative'] }],
    }
    const enhancement = rule('Cognitive Reinforcement', [both])
    enhancement.reading!.compiled!.defaultChoice = 1
    expect(active([doctrina, enhancement], { 'Doctrina Imperatives': ['Protector Imperative', 'Conqueror Imperative'] })).toEqual([
      'Heavy',
      'Assault',
      'Lance',
    ])
  })

  it('joins an option another active rule keeps on, only while that rule is there', () => {
    const doctrines = rule('Combat Doctrines', [])
    const shown = { choices: [state('Tactical Doctrine', 'Precision'), state('Devastator Doctrine', 'Assault')], defaultChoice: 0 }
    const read = { ...doctrines, reading: { ...doctrines.reading!, shown } }
    const adept = rule('Adept of the Codex', [
      { label: 'Active', effects: [{ role: 'attacker', phases: ['ranged'], activates: ['Tactical Doctrine'] }] },
    ])
    adept.reading!.compiled!.defaultChoice = 1
    const picks = { 'Combat Doctrines': ['Devastator Doctrine'] }
    expect([active([read, adept], picks), active([read], picks)]).toEqual([['Assault', 'Precision'], ['Assault']])
  })
})
