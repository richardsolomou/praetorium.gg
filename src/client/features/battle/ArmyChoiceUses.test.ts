import { describe, expect, it } from 'vitest'
import type { UnitState } from '../../../core/battle'
import type { BattleChoice } from '../../../core/battleChoices'
import type { CombatRule } from '../../../core/combatRules'
import { choiceUnitsOf } from './choiceUnits'

const doctrines: CombatRule = {
  id: 'army:doctrines',
  name: 'Battle Stances',
  source: 'Army rule',
  scope: 'unit',
  description:
    'At the start of the battle round, you can select one of the Battle Stances below. Until the end of the battle round, that Battle Stance is active for your army, and all units from your army that have the Battle Stances ability gain the relevant abilities shown below.\n\n### HOLD STANCE\n\n■ Ranged weapons equipped by models in this unit have the **[HEAVY]** ability.\n\n### ADVANCE STANCE\n\n■ Add 1 to the Toughness characteristic of models in this unit.',
}
const keepsHold: CombatRule = {
  id: 'ability:steady',
  name: 'Steady',
  source: 'Enhancement',
  scope: 'unit',
  description: '',
  reading: {
    compiled: {
      choices: [{ label: 'Active', effects: [{ role: 'attacker', phases: ['ranged', 'melee'], activates: ['Hold Stance'] }] }],
      defaultChoice: 1,
    },
    legacy: [],
    legacyDefault: 1,
    roles: ['attacker'],
  },
}
const choices = [{ rule: doctrines }] as BattleChoice[]
const unit = (key: string, name: string, extra: Partial<UnitState> = {}) =>
  ({ key, entryId: key.slice(2), name, destroyed: false, ...extra }) as UnitState
const squad = unit('0-squad', 'Intercessor Squad')
const captain = unit('1-captain', 'Captain', { attachedTo: '0-squad' })
const priced = [
  { key: 0, entryId: 'squad' },
  { key: 1, entryId: 'captain' },
]
const ownPick = { rule: 'Battle Stances', to: 'unit' as const, source: 'Tactical Acumen' }
const combatants = [{ rules: [doctrines] }, { rules: [doctrines, keepsHold], battleChoicePicks: [ownPick] }]

describe("a battle's lines for units that pick an army-wide option on their own", () => {
  it('gives a leader and the unit it joined one line, on the leader that picks, with the option kept always active', () =>
    expect(choiceUnitsOf(choices, [squad, captain], priced, combatants).get('Battle Stances')!.lines).toEqual([
      {
        key: '1-captain',
        members: ['0-squad', '1-captain'],
        name: 'Intercessor Squad + Captain',
        sources: ['Tactical Acumen', 'Steady'],
        picks: true,
        always: ['Hold Stance'],
      },
    ]))

  it("drops a destroyed leader's pick from the unit it led", () =>
    expect(choiceUnitsOf(choices, [squad, { ...captain, destroyed: true }], priced, combatants).get('Battle Stances')!.lines).toEqual([]))

  it('gives no line where the frozen units hold no picks, as in a battle fielded before they did', () =>
    expect(
      choiceUnitsOf(choices, [squad, captain], priced, [{ rules: [doctrines] }, { rules: [doctrines] }]).get('Battle Stances')!.lines,
    ).toEqual([]))

  it('reads no combatant for a unit whose priced pick is another datasheet', () =>
    expect(
      choiceUnitsOf(choices, [squad, captain], [priced[0]!, { key: 1, entryId: 'lieutenant' }], combatants).get('Battle Stances')!.lines,
    ).toEqual([]))

  it('names the abilities that pick for a selected unit, as Master Tactician does', () =>
    expect(
      choiceUnitsOf(choices, [squad], priced, [
        { rules: [doctrines], battleChoicePicks: [{ rule: 'Battle Stances', to: 'selected-friendly', source: 'Master Tactician' }] },
      ]).get('Battle Stances')!.selecting,
    ).toEqual(['Master Tactician']))
})
