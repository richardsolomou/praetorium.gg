import { useEffect, useMemo, useState } from 'react'
import type { CombatPhase } from '../../../core/combat'
import type { CombatAdjustments } from '../../../core/combatAdjustments'
import { strongestWeaponPreferences, type CombatantSnapshot } from '../../../core/combatMatchup'
import { combatCalculator } from './combatCalculation'
import { useQueryClient } from '@tanstack/react-query'
import type { CombatAnswer } from '../../../core/combatMatchup'
import type { MatchupEstimateRequest } from '../../../contracts/combatCalculation'
import { matchupInputs } from '../../../shared/matchupInputs'
import { matchupEstimateQuery } from '../../queries'

/** The units facing each other as the server reads them, so it can work the matchup out while they load here. */
export type MatchupReads = Pick<MatchupEstimateRequest, 'attacker' | 'defender'>
/** How long the units, once loaded, wait for an estimate still on its way before they are calculated here step by step. */
const ESTIMATE_WAIT_MS = 1_500

/**
 * Weapon choices the player left open take the option that does most against this defender; only their own picks are saved.
 * The server works them out with the result in one answer (`estimateMatchup`), asked for with the units themselves, which
 * stands only where it was worked out from what they turned out to be. `answer` is then the matchup's own result.
 */
export function useStrongestPreferences({
  attacker,
  defender,
  preferences,
  excludedWeapons,
  allocation,
  adjustments,
  retry,
  pending,
  failed,
  reads,
}: {
  attacker: CombatantSnapshot | null
  defender: CombatantSnapshot | null
  preferences: Record<string, string>
  excludedWeapons: Record<CombatPhase, string[]>
  allocation: readonly string[]
  adjustments: CombatAdjustments
  retry: number
  pending: boolean
  failed: boolean
  reads?: MatchupReads
}) {
  const [strongest, setStrongest] = useState<{ key: string; preferences: Record<string, string>; answer?: CombatAnswer } | null>(null)
  const queryClient = useQueryClient()
  const estimateKey = useMemo(
    () =>
      reads && !retry
        ? JSON.stringify({
            ...reads,
            preferences,
            excluded: excludedWeapons,
            allocation: [...allocation],
            adjustments,
          } satisfies MatchupEstimateRequest)
        : null,
    [reads, retry, preferences, excludedWeapons, allocation, adjustments],
  )
  const estimate = (key: string) => queryClient.query(matchupEstimateQuery(JSON.parse(key) as MatchupEstimateRequest)).catch(() => null)
  useEffect(() => {
    if (estimateKey && navigator.onLine) void estimate(estimateKey)
    // Asked once for each matchup; the client that asks never changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps, react/exhaustive-effect-dependencies
  }, [estimateKey])
  const strongestKey = useMemo(
    () => JSON.stringify([attacker, defender, preferences, excludedWeapons, allocation, adjustments, retry]),
    [attacker, defender, preferences, excludedWeapons, allocation, adjustments, retry],
  )
  const choosing = !pending && !failed && Boolean(attacker && defender) && strongest?.key !== strongestKey
  useEffect(() => {
    if (pending || failed || !attacker || !defender) return
    const controller = new AbortController()
    const calculator = combatCalculator()
    const settle = (found: Record<string, string>, answer?: CombatAnswer) => {
      if (!controller.signal.aborted) setStrongest({ key: strongestKey, preferences: found, ...(answer ? { answer } : {}) })
    }
    const choices = { preferences, excluded: excludedWeapons, allocation }
    const estimated = async () => {
      if (!estimateKey || !navigator.onLine) return null
      const [found, inputs] = await Promise.all([
        Promise.race([estimate(estimateKey), new Promise<null>((resolve) => setTimeout(() => resolve(null), ESTIMATE_WAIT_MS))]),
        matchupInputs(attacker, defender, choices, adjustments),
      ])
      return found?.inputs === inputs ? found : null
    }
    void estimated()
      .catch(() => null)
      .then(async (found) => {
        if (controller.signal.aborted) return
        if (found) return settle(found.preferences, found.answer)
        settle(
          await strongestWeaponPreferences(attacker, defender, choices, adjustments, (requests) =>
            calculator.calculate(requests, controller.signal),
          ),
        )
      })
      .catch(() => settle(preferences))
      .finally(() => calculator.dispose())
    return () => controller.abort()
    // strongestKey stands for every input the search reads, by value: listing the inputs themselves, new objects each
    // render, would restart the search every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps, react/exhaustive-effect-dependencies
  }, [strongestKey, pending, failed])
  const current = strongest?.key === strongestKey ? strongest : null
  return { chosen: current?.preferences ?? preferences, choosing, answer: current?.answer }
}
