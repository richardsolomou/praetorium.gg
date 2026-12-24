import { describe, expect, it } from 'vitest'
import {
  BATTLE_PICK,
  type CombatRule,
  type CombatRuleChoice,
  type CombatRuleEffect,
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
  const ruled = withBattlePicks(rules, picks)
  return combatRuleSelections(ruled, selections)
    .active(ruled)
    .flatMap(({ effects }) => effects.flatMap(({ keyword }) => keyword ?? []))
}

describe('a rule whose options a battle recorded', () => {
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
