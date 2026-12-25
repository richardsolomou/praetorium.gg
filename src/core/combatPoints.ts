import type { CombatResult } from './combat'

/** What the list pays for one member, and the models it was fielded with. */
export type FieldedPoints = { points: number; models: number }

export const damagePerHundredPoints = (result: Pick<CombatResult, 'meanDamage'>, points: number) => (result.meanDamage * 100) / points

/**
 * Each member's points are shared equally between the models it was fielded with, and a wounded model still standing is worth all of its
 * share; `kills` is the exact chance of each number destroyed, in the order the `groups` fall, and `members` names each group's member.
 */
export function pointsRemoved(
  { kills }: Pick<CombatResult, 'kills'>,
  groups: readonly { models: number }[],
  members: readonly number[],
  fielded: readonly FieldedPoints[],
) {
  const worth = groups.flatMap(({ models }, group) => {
    const member = fielded[members[group]!]!
    return Array.from({ length: models }, () => member.points / member.models)
  })
  let removed = 0
  let total = 0
  kills.forEach((chance, count) => {
    if (count) removed += worth[count - 1]!
    total += chance * removed
  })
  return total
}
