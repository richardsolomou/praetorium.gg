import { useMemo } from 'react'
import type { CombatPhase } from '../../../core/combat'
import type { CombatAdjustments } from '../../../core/combatAdjustments'
import type { LoadoutSpace } from '../../../core/combatLoadouts'
import { loadoutSides, type CombatAnswer, type CombatantSnapshot, type CombatRequest } from '../../../core/combatMatchup'
import { withoutAttackOrder } from '../../../core/combatScenario'
import { combatUnitKeywords } from '../../../core/combatUnit'
import type { LoadoutOptimization } from './LoadoutOdds'
import type { CombatMatchupView } from './matchupModifiers'
import { useLoadoutOdds } from './useLoadoutOdds'

type Props = {
  attacker: CombatantSnapshot | null
  defender: CombatantSnapshot | null
  matchup: CombatMatchupView
  adjustments: CombatAdjustments
  preferences: Record<string, string>
  playerPreferences: Record<string, string>
  excluded: Record<CombatPhase, string[]>
  scenarios: CombatRequest
  answer: CombatAnswer | undefined
  space: LoadoutSpace | null | undefined
  pending: boolean
  /** The weapon choices are still being worked out, so the odds wait for them. */
  choosing: boolean
  failed: boolean
  matchupKey: string
  /** Kept between renders, as the optimization is handed on again when it changes. */
  onPreferences: (preferences: Record<string, string>) => void
}

/** The odds of the attacker's loadouts, and what a search for its best one starts from. */
export function useLoadoutOptimization({
  attacker,
  defender,
  matchup,
  adjustments,
  preferences,
  playerPreferences,
  excluded,
  scenarios,
  answer,
  space,
  pending,
  choosing,
  failed,
  matchupKey,
  onPreferences,
}: Props) {
  const { defenceRules, sequenceError } = matchup
  const scoring = useMemo(
    () =>
      attacker && defender && !attacker.allocationRequired && !pending && !failed
        ? {
            sheet: attacker.sheet,
            carriers: attacker.carriers,
            models: attacker.models,
            ruleChoices: attacker.ruleChoices,
            companions: attacker.companions,
            sequenceError,
            preferences,
            excluded,
            ...loadoutSides(matchup, combatUnitKeywords(defender), adjustments),
          }
        : null,
    [attacker, defender, pending, failed, sequenceError, preferences, excluded, matchup, adjustments],
  )
  const odds = useLoadoutOdds({
    space,
    scoring: choosing ? null : scoring,
    expected: scenarios,
    // A failed load is not pending: the odds clear rather than wait greyed out for prices that never arrive.
    pending: (pending || choosing) && !failed,
    matchupKey,
  })
  const key = useMemo(
    () =>
      JSON.stringify({
        key: JSON.stringify([defender, adjustments, defenceRules, attacker?.models]),
        preferences,
        playerPreferences,
        excluded,
        results: answer ? { combined: answer.combined?.result, ranged: answer.ranged?.result, melee: answer.melee?.result } : undefined,
        scoring,
        expected: scenarios,
      } satisfies Omit<LoadoutOptimization, 'apply'>),
    [defender, adjustments, defenceRules, attacker?.models, preferences, playerPreferences, excluded, answer, scoring, scenarios],
  )
  const optimization = useMemo<LoadoutOptimization>(
    () => ({
      ...(JSON.parse(key) as Omit<LoadoutOptimization, 'apply'>),
      // The search scored every loadout without the weapons switched off, so they stay off, and from the
      // attack order searched for the current loadout, which the new loadout searches again.
      apply: (optimized) => onPreferences(withoutAttackOrder(optimized)),
    }),
    [key, onPreferences],
  )
  return { odds, optimization }
}
