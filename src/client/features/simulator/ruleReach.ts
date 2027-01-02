import { beyondTargeting } from '../../../core/combat'
import { type CombatRuleChoice, fightsBack, reachesWeapon } from '../../../core/combatRules'

type RangedWeapon = { name: string; equipmentName?: string; range: number }

/**
 * So a rule that changes nothing at the distance set never reads as if it did; one that lets destroyed
 * models answer stands only for one attacker (`several`), and undefined means the rule does what it says
 * or no distance decides it.
 */
export function ruleReach(
  { effects }: Pick<CombatRuleChoice, 'effects'>,
  distance: number | undefined,
  weapons: readonly RangedWeapon[],
  several = false,
) {
  if (several && effects.some(fightsBack)) return 'not counted with several attackers'
  const limit = effects.find((effect) => effect.options?.targetableWithin)?.options?.targetableWithin
  if (limit) {
    if (distance === undefined) return 'no effect until you set a range'
    return beyondTargeting({ phase: 'ranged', distance, targetableWithin: limit })
      ? `no shooting at ${distance}"`
      : `no effect at ${distance}"`
  }
  const rolled = effects.find((effect) => effect.mortalWounds?.withAttacks)
  if (!rolled || distance === undefined) return undefined
  const reached = weapons.filter((weapon) => reachesWeapon(rolled, weapon))
  return reached.length && reached.every(({ range }) => range < distance) ? `no effect at ${distance}"` : undefined
}
