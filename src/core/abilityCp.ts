import type { ReminderMoment, ReminderTiming } from './reminders'
import type { Phase } from './battlePhases'

/**
 * What must hold of the unit with the ability as its moment comes: set up on the battlefield (`on-battlefield`), or the
 * side's Warlord (`warlord`). Either way the fold never applies a gain whose holder is destroyed.
 */
export const CP_GAIN_CONDITIONS = ['on-battlefield', 'warlord'] as const
export type CpGainCondition = (typeof CP_GAIN_CONDITIONS)[number]

/** The most typed CP gains one fielded unit freezes. */
export const CP_GAINS_MAX = 10

/**
 * An ability's 1 CP at a fixed moment of the battle, frozen with the unit holding it when its list is fielded, as VS Data's
 * `cpGain` types it: the ability's name, which the report names the gain by, the moment in a reminder's form, and its
 * condition.
 */
export type FrozenCpGain = { ability: string; timing: ReminderTiming; condition?: CpGainCondition }

/** A moment the fold reaches: which kind, in which battle round, the phase for a phase moment, and whose turn it is. */
export type CpBoundary = { moment: ReminderMoment; round: number; phase: Phase | null; side: number | null }

/**
 * Whether a gain held on `side` comes at this moment: the same kind of moment, its phase for a phase moment, the turn it
 * names for a phase or turn moment (a battle round's is for both players), and only the first battle round's where it
 * says so.
 */
export function cpGainAt(timing: ReminderTiming, boundary: CpBoundary, side: number): boolean {
  if (timing.moment !== boundary.moment) return false
  if (timing.firstRoundOnly && boundary.round !== 1) return false
  if (timing.phase !== null && timing.phase !== 'any' && timing.phase !== boundary.phase) return false
  if (timing.moment === 'round-start' || timing.moment === 'round-end') return true
  const own = boundary.side === side
  return timing.turn === 'either' || (timing.turn === 'your-turn' ? own : !own)
}
