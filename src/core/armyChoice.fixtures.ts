import type { ChoiceClock, FrozenChoiceLimit } from './armyChoiceLimits'
import type { ArmyChoiceUse, BattleMoment } from './battle'
import type { BattleChoice, ChoiceSelection } from './battleChoices'
import { ALICE } from './battle.fixtures'
import { PHASES, type Phase } from './battlePhases'

export const at = (round: number, turn = ALICE, phase: Phase = 'command'): BattleMoment => ({ round, phase, turn })
export const clockAt = (now: BattleMoment): ChoiceClock => ({
  now,
  order: (moment) => ((moment.round - 1) * 2 + (moment.turn === ALICE ? 0 : 1)) * PHASES.length + PHASES.indexOf(moment.phase),
  own: (turn) => turn === ALICE,
})
export const choiceOf = (rule: string, labels: string[], limit = 1) =>
  ({ rule: { name: rule }, options: labels.map((label) => ({ label, effects: [] })), armyWide: true, limit }) as unknown as BattleChoice
export const use = (rule: string, option: string, moment: BattleMoment, extra: Partial<ArmyChoiceUse> = {}): ArmyChoiceUse => ({
  rule,
  option,
  ...moment,
  ...extra,
})
export const ownCommand = { moment: 'phase-start', phase: 'command', turn: 'your-turn' } as const
export const limited = (rule: string, selection: ChoiceSelection, extra: Omit<FrozenChoiceLimit, 'rule' | 'selection'> = {}) => [
  { rule, selection, ...extra },
]

export const DOCTRINES = 'Combat Doctrines'
export const doctrines = choiceOf(DOCTRINES, ['Assault', 'Devastator', 'Tactical'])
export const doctrineLimits = limited(DOCTRINES, {
  choose: 1,
  at: [ownCommand],
  repeat: 'once-per-battle',
  lasts: 'next-own-command-phase',
})

export const DRUGS = 'Combat Drugs'
export const drugs = choiceOf(DRUGS, ['Hypex', 'Serpentin', 'Painbringer'])
export const drugLimits = limited(DRUGS, {
  choose: 1,
  roll: { count: 2, spends: false, duplicates: 'no-effect' },
  at: [ownCommand],
  repeat: 'once-per-battle',
  lasts: 'next-own-command-phase',
})

/**
 * Code Chivalric's Oath as fielding freezes it (`choiceSelectionOf`): a Deed held until completed and a Quality for the
 * battle, each chosen or rolled on its own before the battle. The option names are placeholders.
 */
export const OATH = 'Code Chivalric'
export const oath = choiceOf(OATH, ['First Deed', 'Second Deed', 'First Quality', 'Second Quality'])
const roll = { count: 1, spends: true, duplicates: 'no-effect' } as const
export const oathLimits = limited(OATH, {
  choose: 2,
  at: [{ moment: 'battle-formations' }],
  repeat: 'free',
  lasts: 'battle',
  parts: [
    { name: 'Deed', options: ['First Deed', 'Second Deed'], choose: 1, roll, lasts: 'until-completed' },
    { name: 'Quality', options: ['First Quality', 'Second Quality'], choose: 1, roll, lasts: 'battle' },
  ],
})
/**
 * Heroes of Legend as fielding freezes VS Data's record of it: another Oath at the start of each own turn once the Deed is
 * completed, no option twice, the Qualities building up.
 */
export const heroicOathLimits = limited(OATH, {
  ...oathLimits[0]!.selection,
  at: [{ moment: 'battle-formations' }, { moment: 'turn-start', phase: null, turn: 'your-turn' }],
  repeat: 'once-per-battle',
  stacks: true,
})
