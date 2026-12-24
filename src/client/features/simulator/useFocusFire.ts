import { posthog } from 'posthog-js'
import { useEffect, useEffectEvent, useMemo, useRef, useState } from 'react'
import type { CombatPhase, CombatResult } from '../../../core/combat'
import type { CombatAdjustments } from '../../../core/combatAdjustments'
import {
  focusFireOrderProblems,
  focusFireSequence,
  focusFireShares,
  type FocusFireSide,
  type FocusFireStep,
} from '../../../core/combatFocusFire'
import { inSequence, noExclusions, strongestWeaponPreferences, type CombatAnswer, type CombatRequest } from '../../../core/combatMatchup'
import type { AttackerPhases } from '../../../contracts/simulatorState'
import { combatCalculator } from './combatCalculation'
import type { CombatEntryPoint } from './useCombatOutcome'
import { commandRerolled, phases, withoutCommandReroll } from './matchupModifiers'

export type NamedSide = FocusFireSide & { name: string }
/** Another unit attacking the same target, or why it can't attack yet. */
export type JoiningAttacker = {
  side: NamedSide
  phases: AttackerPhases
  preferences: Readonly<Record<string, string>>
  blocked?: string
}
export type AttackerShare = { name: string; damage: number; kills: number }

type FocusFire = {
  defender: NamedSide
  first: NamedSide
  others: readonly JoiningAttacker[]
  /** The first unit's weapon choices once settled, and the weapons it leaves out. */
  chosen: Readonly<Record<string, string>>
  excluded: Readonly<Record<CombatPhase, readonly string[]>>
  allocation: readonly string[]
  adjustments: CombatAdjustments
}
type FocusFireOutcome = { result: CombatResult; shares: AttackerShare[]; without?: CombatResult } | { error: string; refused?: true }

/** The defender's own modifiers hold against every attacker, but the attacks' and a Command Re-roll are the first unit's. */
export function joiningAdjustments({ target, feelNoPain }: CombatAdjustments): CombatAdjustments {
  const { commandReroll: _commandReroll, ...defences } = target ?? {}
  return { ...(target ? { target: defences } : {}), ...(feelNoPain ? { feelNoPain } : {}) }
}

/** Every unit's attacks in a turn's order: each shoots in the order listed, then each fights. */
export function focusFireTurn(
  { first, others, chosen, excluded, adjustments }: Omit<FocusFire, 'defender' | 'allocation'>,
  joined: readonly Readonly<Record<string, string>>[],
) {
  const units = [
    { side: first, phases: 'both' as AttackerPhases, preferences: chosen, excluded, adjustments },
    ...others.map((other, at) => ({
      side: other.side,
      phases: other.phases,
      preferences: joined[at]!,
      excluded: noExclusions(),
      adjustments: joiningAdjustments(adjustments),
    })),
  ]
  const steps: FocusFireStep[] = []
  const attackers: number[] = []
  for (const [phase] of phases)
    units.forEach(({ phases: attacksIn, ...unit }, attacker) => {
      if (attacksIn !== 'both' && attacksIn !== phase) return
      steps.push({ ...unit, phase })
      attackers.push(attacker)
    })
  return { steps, attackers, names: units.map(({ side }) => side.name) }
}

async function calculateFocusFire(
  input: FocusFire,
  calculate: (requests: CombatRequest[]) => Promise<CombatAnswer[]>,
): Promise<FocusFireOutcome> {
  const { defender, others, adjustments, allocation } = input
  const blocked = others.flatMap((other) => other.blocked ?? [])
  if (blocked.length) return { error: blocked.join(' '), refused: true }
  const joined: Record<string, string>[] = []
  for (const other of others)
    joined.push(
      // As the assistants' tool settles them: against the defender at the start, in the phases this unit attacks in.
      await strongestWeaponPreferences(
        inSequence(other.side.snapshot),
        inSequence(defender.snapshot),
        { preferences: other.preferences, excluded: noExclusions(), allocation },
        joiningAdjustments(adjustments),
        async (requests) => {
          const wanted = requests.filter((request) => other.phases === 'both' || request[other.phases])
          const answers = wanted.length ? await calculate(wanted) : []
          return requests.map((request) => answers[wanted.indexOf(request)] ?? { ranged: null, melee: null })
        },
      ),
    )
  const { steps, attackers, names } = focusFireTurn(input, joined)
  const sequence = focusFireSequence(defender, steps, allocation)
  const reasons = [
    ...focusFireOrderProblems(steps),
    ...sequence.refusals.flatMap((refusals, at) => {
      const unsupported = sequence.steps[at]!.matchup.plans[steps[at]!.phase]?.errors ?? []
      return refusals.map((reason) => (unsupported.includes(reason) ? `${names[attackers[at]!]}: ${reason}` : reason))
    }),
  ]
  if (reasons.length || !sequence.request) return { error: [...new Set(reasons)].join(' '), refused: true }
  const without = commandRerolled(adjustments)
    ? focusFireSequence(defender, focusFireTurn({ ...input, adjustments: withoutCommandReroll(adjustments) }, joined).steps, allocation)
        .request
    : null
  const [answer, compared] = await calculate([sequence.request, ...(without ? [without] : [])])
  const results = answer?.steps?.results ?? []
  const result = results.at(-1)
  if (!result || answer?.steps?.failed) return { error: answer?.steps?.failed?.error ?? 'The calculation failed. Try again.' }
  const last = compared?.steps?.failed ? undefined : compared?.steps?.results.at(-1)
  return {
    result,
    shares: focusFireShares(results, attackers).map((share, attacker) => ({ name: names[attacker]!, ...share })),
    ...(last ? { without: last } : {}),
  }
}

/** Several units against the defender in turn, each meeting the exact losses the ones before it leave; null for one attacker. */
export function useFocusFire(
  input: FocusFire | null,
  {
    waiting,
    retry,
    entryPoint,
    matchupKey,
    onCompleted,
  }: { waiting: boolean; retry: number; entryPoint: CombatEntryPoint; matchupKey: string; onCompleted?: () => void },
) {
  const completed = useEffectEvent(() => onCompleted?.())
  // Once for each outcome of a matchup, as the one-attacker estimate reports.
  const reported = useRef({ matchupKey, outcomes: new Set<string>() })
  const report = useEffectEvent((outcomeKind: 'calculated' | 'refused' | 'failed', attackers: number) => {
    if (reported.current.matchupKey !== matchupKey) reported.current = { matchupKey, outcomes: new Set() }
    if (reported.current.outcomes.has(outcomeKind)) return
    reported.current.outcomes.add(outcomeKind)
    posthog.capture('combat_several_attackers_simulated', { source: entryPoint, outcome: outcomeKind, attackers })
  })
  const [outcome, setOutcome] = useState<{ key: string; answer: FocusFireOutcome } | null>(null)
  const key = useMemo(() => (input ? JSON.stringify([input, retry]) : ''), [input, retry])
  useEffect(() => {
    if (!key || waiting) return
    const [asked] = JSON.parse(key) as [FocusFire, number]
    const controller = new AbortController()
    const calculator = combatCalculator()
    const settle = (answer: FocusFireOutcome) => {
      if (controller.signal.aborted) return
      setOutcome({ key, answer })
      report('result' in answer ? 'calculated' : answer.refused ? 'refused' : 'failed', asked.others.length + 1)
      if ('result' in answer) completed()
    }
    void calculateFocusFire(asked, (requests) => calculator.calculate(requests, controller.signal))
      .then(settle, () => settle({ error: 'The calculation failed. Try again.' }))
      .finally(() => calculator.dispose())
    return () => controller.abort()
  }, [key, waiting])
  if (!input) return null
  const current = outcome?.key === key
  const answer = outcome?.answer
  return {
    updating: waiting || !current,
    /** The last sequence calculated, kept on screen while a new one is. */
    calculated: answer && 'result' in answer ? answer : undefined,
    error: current && answer && 'error' in answer ? answer.error : undefined,
    /** The units can't attack as they are set up, so calculating again would say the same. */
    refused: Boolean(current && answer && 'refused' in answer),
  }
}
