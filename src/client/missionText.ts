/** Shared by the reference sheet and the payout prompt, so both say the same thing about a card. */
import { appliesInMode, type MissionAward } from '../core/scoring'
export { awardTotal } from '../core/scoring'
export { momentsLabel, roundLabel, timingLabel, title } from '../core/awardTiming'

export type { MissionAward } from '../core/scoring'

/**
 * Payouts the source puts in one group are tiers and only the better scores; anything ungrouped can pay alongside
 * others.
 */
export function alternatives(chosen: Pick<MissionAward, 'group'>, other: Pick<MissionAward, 'group'>) {
  return chosen.group !== null && chosen.group === other.group
}

export function payoutJoin(award: Pick<MissionAward, 'group'>, previous: Pick<MissionAward, 'group'> | undefined): 'or' | 'plus' | null {
  if (!previous) return null
  return alternatives(award, previous) ? 'or' : 'plus'
}

/**
 * A payout per something is a count unless it is grouped, since the question about a tier is which one, not how many.
 */
export function counted(award: Pick<MissionAward, 'per' | 'group'>) {
  return award.per !== null && award.group === null
}

/** Null when unbounded; rounded up because a card paying 2 VP each up to 5 still pays on the third one. */
export function awardLimit(award: Pick<MissionAward, 'vp' | 'max'>): number | null {
  if (award.max === null || award.vp <= 0) return null
  return Math.max(1, Math.ceil(award.max / award.vp))
}

export const conditionLabel = (award: MissionAward): string | null => award.criteria

/** Re-exported so the sheet that prints a card and the prompt that asks about it admit exactly the same payouts. */
export { appliesInMode }

const triggerKey = (trigger: MissionAward['trigger']) =>
  [trigger.timing, trigger.phase, trigger.playerTurn, trigger.roundMin, trigger.roundMax].join('|')
export const groupKey = ({ award, triggers }: { award: MissionAward; triggers: readonly MissionAward['trigger'][] }) =>
  [award.mode, ...triggers.map(triggerKey)].join('/')
