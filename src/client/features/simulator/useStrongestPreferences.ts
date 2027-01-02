import { useEffect, useLayoutEffect, useMemo, useState } from 'react'
import type { CombatPhase } from '../../../core/combat'
import type { CombatAdjustments } from '../../../core/combatAdjustments'
import { strongestWeaponPreferences, type CombatantSnapshot } from '../../../core/combatMatchup'
import { combatCalculator } from './combatCalculation'
import { settleOnDevice, type SettledMatchup } from './deviceMatchup'
import { commandRerolled, withoutCommandReroll } from './matchupModifiers'
import type { CombatAnswer } from '../../../core/combatMatchup'
import type { MatchupEstimateRequest } from '../../../contracts/combatCalculation'
import { useStableValue } from '../../useStableValue'
import { matchupInputs } from '../../../shared/matchupInputs'

/** The units facing each other as the server reads them, and the way to ask it to work them out while they load here. */
export type MatchupReads = {
  units: Pick<MatchupEstimateRequest, 'attacker' | 'defender'>
  ask: (request: MatchupEstimateRequest) => Promise<{ inputs: string; preferences: Record<string, string>; answer: CombatAnswer } | null>
}
/** How long the device has the matchup to itself before the server is asked too. */
const BACKUP_AFTER_MS = 150
/** How long the server's estimate is waited for before the matchup is worked out step by step. */
const ESTIMATE_WAIT_MS = 1_500

/**
 * Only the player's own picks are saved; the server's `estimateMatchup` answer stands only where it was
 * worked out from what the units turned out to be, and `answer` is then the matchup's own result.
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
  const [strongest, setStrongest] = useState<
    ({ key: string; units: unknown[] } & Partial<SettledMatchup> & Pick<SettledMatchup, 'preferences'>) | null
  >(null)
  const estimateKey = useMemo(
    () =>
      reads && !retry
        ? JSON.stringify({
            ...reads.units,
            preferences,
            excluded: excludedWeapons,
            allocation: [...allocation],
            adjustments,
          } satisfies MatchupEstimateRequest)
        : null,
    [reads, retry, preferences, excludedWeapons, allocation, adjustments],
  )
  const estimate = (key: string) => reads!.ask(JSON.parse(key) as MatchupEstimateRequest).catch(() => null)
  useEffect(() => {
    if (pending && estimateKey && navigator.onLine) void estimate(estimateKey)
    // Asked once for each matchup; how it is asked never changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps, react/exhaustive-effect-dependencies
  }, [estimateKey, pending])
  const strongestKey = useMemo(
    () => JSON.stringify([attacker, defender, preferences, excludedWeapons, allocation, adjustments, retry]),
    [attacker, defender, preferences, excludedWeapons, allocation, adjustments, retry],
  )
  const choosing = !pending && !failed && Boolean(attacker && defender) && strongest?.key !== strongestKey
  // In the commit itself, as an effect would wait for its paint and the answer with it.
  useLayoutEffect(() => {
    if (pending || failed || !attacker || !defender) return
    const controller = new AbortController()
    const { signal } = controller
    const choices = { preferences, excluded: excludedWeapons, allocation }
    const settle = (found: Partial<SettledMatchup> & Pick<SettledMatchup, 'preferences'>) => {
      if (signal.aborted) return
      setStrongest({ key: strongestKey, units: [attacker, defender, preferences, excludedWeapons], ...found })
      controller.abort()
    }
    const estimated = async () => {
      if (!estimateKey || !navigator.onLine) return null
      const [found, inputs] = await Promise.all([
        Promise.race([estimate(estimateKey), new Promise<null>((resolve) => setTimeout(() => resolve(null), ESTIMATE_WAIT_MS))]),
        matchupInputs(attacker, defender, choices, adjustments),
      ])
      return found?.inputs === inputs ? { preferences: found.preferences, answer: found.answer } : null
    }
    const stepwise = async () => {
      const calculator = combatCalculator()
      try {
        return {
          preferences: await strongestWeaponPreferences(attacker, defender, choices, adjustments, (requests) =>
            calculator.calculate(requests, signal),
          ),
        }
      } finally {
        calculator.dispose()
      }
    }
    const backup = async () => {
      if (signal.aborted) return
      const found = await estimated().catch(() => null)
      if (!signal.aborted) settle(found ?? (await stepwise().catch(() => ({ preferences }))))
    }
    const waiting = navigator.onLine ? setTimeout(() => void backup(), BACKUP_AFTER_MS) : undefined
    settleOnDevice(
      {
        attacker,
        defender,
        choices,
        adjustments,
        ...(commandRerolled(adjustments) ? { compared: withoutCommandReroll(adjustments) } : {}),
      },
      signal,
    ).then(settle, () => {
      // Online, the backup is already on its way or about to be.
      if (waiting === undefined) void backup()
    })
    return () => {
      clearTimeout(waiting)
      controller.abort()
    }
    // strongestKey stands for every input the search reads, by value: listing the inputs themselves, new objects each
    // render, would restart the search every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps, react/exhaustive-effect-dependencies
  }, [strongestKey, pending, failed])
  const current = strongest?.key === strongestKey ? strongest : null
  // While only the modifiers changed, the last choices stand until the next are found, so the weapons are not read again between the two.
  const same = [attacker, defender, preferences, excludedWeapons].every((value, at) => value === strongest?.units[at])
  return {
    chosen: useStableValue((current ?? (same ? strongest : null))?.preferences ?? preferences),
    choosing,
    answer: current?.answer,
    without: current?.without,
  }
}
