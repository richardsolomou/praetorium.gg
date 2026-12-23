import type { CombatPhase, CombatResult } from '../../../core/combat'
import type { CombatantSnapshot } from '../../../core/combatMatchup'
import type { combatMatchup } from '../../../core/combatMatchup'

export const DRILL_ROUNDS = 10
/** An attack that averages less than this has nothing to estimate, so it is never asked. */
const WORTH_ASKING = 0.5

type Plan = NonNullable<ReturnType<typeof combatMatchup>['plans'][CombatPhase]>

export type DrillQuestion = {
  id: string
  phase: CombatPhase
  attacker: { name: string; unit: CombatantSnapshot; weapons: Plan['used'] }
  defender: { name: string; unit: CombatantSnapshot; wounds: number; list: { id: string; name: string; event: string } }
  result: CombatResult
  /** The same matchup as a simulator link, where a link can carry it. */
  simulator: string | null
}
export type DrillAnswer = { question: DrillQuestion; guess: number }

/** Within one wound of the average, or a fifth of it for an attack that does more than five. */
export const closeGuess = (guess: number, average: number) => Math.abs(guess - average) <= Math.max(1, average / 5)

/** The phase the unit does most in, which is the one a player would use it for, or none where neither is worth asking about. */
export function drillPhase(answer: Partial<Record<CombatPhase, { result?: CombatResult } | null>>): CombatPhase | null {
  const damage = (phase: CombatPhase) => answer[phase]?.result?.meanDamage ?? 0
  const phase = damage('melee') > damage('ranged') ? 'melee' : 'ranged'
  return damage(phase) >= WORTH_ASKING ? phase : null
}

export const pickOne = <T>(items: readonly T[]) => items[Math.floor(Math.random() * items.length)]

export function shuffled<T>(items: readonly T[]) {
  const order = [...items]
  for (let at = order.length - 1; at > 0; at--) {
    const other = Math.floor(Math.random() * (at + 1))
    ;[order[at], order[other]] = [order[other]!, order[at]!]
  }
  return order
}
