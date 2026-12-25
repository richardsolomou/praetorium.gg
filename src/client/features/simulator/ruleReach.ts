import { beyondTargeting } from '../../../core/combat'
import { type CombatRuleChoice, fightsBack, reachesWeapon } from '../../../core/combatRules'

/** A ranged weapon the unit carries, by its name and Range in inches. */
type RangedWeapon = { name: string; range: number }

/**
 * What a switched-on rule does at the distance set, where the distance decides it, so a rule that changes nothing there
 * never reads as if it did: a limit on who can target the unit, which holds once a distance is set, or mortal wounds that
 * come with attacks. So does one that lets destroyed models answer, whose line stands only for one attacker (`several`).
 * Undefined for any other rule, and where the rule does what it says.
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
  const reached = weapons.filter(({ name }) => reachesWeapon(rolled, name))
  return reached.length && reached.every(({ range }) => range < distance) ? `no effect at ${distance}"` : undefined
}
