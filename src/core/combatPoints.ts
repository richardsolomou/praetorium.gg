import type { CombatResult } from './combat'

/** One member of a defending unit: what the list pays for it, and the models it was fielded with. */
export type FieldedPoints = { points: number; models: number }

/** Wounds lost for every 100 points of what attacks. */
export const damagePerHundredPoints = (result: Pick<CombatResult, 'meanDamage'>, points: number) => (result.meanDamage * 100) / points

/**
 * The mean points of the defender's models destroyed. Each member's points are shared equally between the models it was
 * fielded with, so a squad already below strength is worth less, and a wounded model still standing is worth all of its
 * share. `kills` is the exact chance of each number of models destroyed, in the order the `groups` fall; `members` names
 * the member each group's models belong to.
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
