import { useEffect, useEffectEvent, useMemo, useRef, useState } from 'react'
import { posthog } from 'posthog-js'
import type { CombatAnswer, CombatRequest } from '../../../core/combatMatchup'
import { calculateCombatPair } from './combatCalculation'

export type CombatEntryPoint = 'standalone' | 'roster' | 'battle'

/** `refused` is whether the combined estimate's error is the matchup's own refusal rather than a failed calculation. */
export function combatOutcomeEvent(answer: CombatAnswer, source: CombatEntryPoint, refused = false) {
  const shooting = Boolean(answer.ranged?.result)
  const melee = Boolean(answer.melee?.result)
  const combined = !answer.combined ? 'none' : answer.combined.result ? 'calculated' : refused ? 'refused' : 'failed'
  if (shooting || melee) return { name: 'combat_simulation_completed', properties: { source, shooting, melee, combined } } as const
  if (answer.ranged?.error || answer.melee?.error)
    return { name: 'combat_simulation_failed', properties: { source, reason: 'calculation' } } as const
  return null
}

export function useCombatOutcome({
  scenarios,
  scenariosWithout,
  pending,
  failed,
  choosing,
  retry,
  entryPoint,
  matchupKey,
  onCompleted,
  known,
  knownWithout,
}: {
  scenarios: CombatRequest
  scenariosWithout: CombatRequest | null
  pending: boolean
  failed: boolean
  choosing: boolean
  retry: number
  entryPoint: CombatEntryPoint
  /** Names the units facing each other, as each matchup reports its outcome once. */
  matchupKey: string
  onCompleted?: () => void
  /** The scenarios' answer where it came with the weapon choices (`useStrongestPreferences`). */
  known?: CombatAnswer
  knownWithout?: CombatAnswer
}) {
  const [outcome, setOutcome] = useState<{ key: string; attempt: number; answer: CombatAnswer; without?: CombatAnswer } | null>(null)
  const reported = useRef<{ completed?: string; failed?: string }>({})
  const report = useEffectEvent((telemetry: ReturnType<typeof combatOutcomeEvent>) => {
    if (telemetry?.name === 'combat_simulation_completed') {
      onCompleted?.()
      if (reported.current.completed === matchupKey) return
      reported.current.completed = matchupKey
      posthog.capture(telemetry.name, telemetry.properties)
    } else if (telemetry && reported.current.failed !== matchupKey) {
      reported.current.failed = matchupKey
      posthog.capture(telemetry.name, telemetry.properties)
    }
  })
  const requestKey = useMemo(() => JSON.stringify(scenarios), [scenarios])
  const comparisonKey = useMemo(() => JSON.stringify(scenariosWithout), [scenariosWithout])
  const canSimulate = Boolean(scenarios.ranged || scenarios.melee)
  const outcomeKey = `${requestKey}\n${comparisonKey}`
  // An answer that came with the choices is drawn with them, rather than in a render of its own.
  const settled = known && !pending && !failed && canSimulate && (!scenariosWithout || knownWithout)
  if (settled && (outcome?.key !== outcomeKey || outcome.attempt !== retry))
    setOutcome({ key: outcomeKey, attempt: retry, answer: known, ...(scenariosWithout && knownWithout ? { without: knownWithout } : {}) })
  const updating = pending || choosing || (canSimulate && (outcome?.key !== outcomeKey || outcome?.attempt !== retry))
  useEffect(() => {
    if (pending || failed || choosing) return
    const request = JSON.parse(requestKey) as CombatRequest
    const comparison = JSON.parse(comparisonKey) as CombatRequest | null
    if (!request.ranged && !request.melee) return
    if (settled) return report(combatOutcomeEvent(known, entryPoint, Boolean(request.sequenceError)))
    const controller = new AbortController()
    const key = `${requestKey}\n${comparisonKey}`
    void Promise.all([
      known ?? calculateCombatPair(request, controller.signal),
      comparison && (knownWithout ?? calculateCombatPair(comparison, controller.signal)),
    ])
      .then(([answer, without]) => {
        if (controller.signal.aborted) return
        setOutcome({ key, attempt: retry, answer, ...(without ? { without } : {}) })
        report(combatOutcomeEvent(answer, entryPoint, Boolean(request.sequenceError)))
      })
      .catch(() => {
        if (controller.signal.aborted) return
        setOutcome({
          key,
          attempt: retry,
          answer: {
            ranged: request.ranged ? { error: 'The calculation failed. Try again.' } : null,
            melee: request.melee ? { error: 'The calculation failed. Try again.' } : null,
          },
        })
        report({ name: 'combat_simulation_failed', properties: { source: entryPoint, reason: 'calculation' } })
      })
    return () => controller.abort()
    // `known` arrives with the choices the scenarios are built from, so it never changes alone.
    // eslint-disable-next-line react-hooks/exhaustive-deps, react/exhaustive-effect-dependencies
  }, [requestKey, comparisonKey, pending, failed, choosing, retry, entryPoint])
  /** The outcome only when it answers the current settings; the results keep showing the last one while a new one calculates. */
  const currentOutcome = outcome?.key === outcomeKey ? outcome : null
  return { outcome, currentOutcome, updating }
}
