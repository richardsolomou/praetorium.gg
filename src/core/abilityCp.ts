import { reminderDue, type ReminderMoment, type ReminderTiming } from './reminders'
import type { Phase } from './battlePhases'

/**
 * What must hold of the unit with the ability as its moment comes: set up on the battlefield (`on-battlefield`), or the
 * side's Warlord (`warlord`). Either way a destroyed holder offers nothing (`dueAbilityCpGains`).
 */
export const CP_GAIN_CONDITIONS = ['on-battlefield', 'warlord'] as const
export type CpGainCondition = (typeof CP_GAIN_CONDITIONS)[number]

/** The most typed CP gains one fielded unit freezes. */
export const CP_GAINS_MAX = 10

/**
 * An ability's 1 CP at a fixed moment of the battle, frozen with the unit holding it when its list is fielded, as VS Data's
 * `cpGain` types it: the ability's name, which the CP gain prompt and its claim name the gain by, the moment in a
 * reminder's form, and its condition.
 */
export type FrozenCpGain = { ability: string; timing: ReminderTiming; condition?: CpGainCondition }

/** A moment the battle reaches: which kind, in which battle round, the phase for a phase moment, and whose turn it is. */
export type CpBoundary = { moment: ReminderMoment; round: number; phase: Phase | null; side: number | null }

/** Whether a gain held on `side` comes at this moment, read as an alert's timing is (`reminderDue`), in its battle round. */
export function cpGainAt(timing: ReminderTiming, boundary: CpBoundary, side: number): boolean {
  const turn = boundary.side === null ? 'either' : boundary.side === side ? 'your-turn' : 'opponent-turn'
  return reminderDue(timing, { moment: boundary.moment, phase: boundary.phase, turn } as ReminderTiming, boundary.round)
}
