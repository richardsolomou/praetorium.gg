import { ignoredAdjustments, type IgnoredAdjustment } from './combatAdjustmentEffects'
import type { CombatAdjustments } from './combatAdjustments'
import {
  noExclusions,
  resolveCombatRequest,
  strongestWeaponPreferences,
  type CombatAnswer,
  type CombatantSnapshot,
  type CombatRequest,
} from './combatMatchup'
import { rosterCombatRequest, summarizeRosterCombat, type RosterCombatSummary } from './rosterCombatTable'

/** A unit as a roster table fields it, or why it cannot be. */
export type PairingUnit = { snapshot: CombatantSnapshot | null; error?: string }
/**
 * A pairing's summary, each phase's chances of each number of models destroyed, which a points share reads, and the
 * modifiers that changed nothing in it.
 */
export type RosterPairing = {
  summary: RosterCombatSummary
  kills: Partial<Record<keyof RosterCombatSummary, number[]>>
  ignored: IgnoredAdjustment[]
}
const SUMMARY_PHASES = ['ranged', 'melee', 'combined'] as const

/**
 * One unit against another under `adjustments`, each weapon choice taking the option that does most against that target.
 * `resolve` answers each calculation, of which the pairings of one table ask most more than once.
 */
export async function rosterPairing(
  attacker: PairingUnit,
  defender: PairingUnit,
  adjustments: CombatAdjustments,
  resolve: (request: CombatRequest) => CombatAnswer = (request) => resolveCombatRequest(request),
): Promise<RosterPairing> {
  try {
    const preferences = await strongestWeaponPreferences(
      attacker.snapshot,
      defender.snapshot,
      { preferences: {}, excluded: noExclusions(), allocation: [] },
      adjustments,
      async (requests) => requests.map(resolve),
    )
    const { request, unavailable, matchup } = rosterCombatRequest(
      attacker.snapshot,
      defender.snapshot,
      attacker.error ?? defender.error,
      preferences,
      adjustments,
    )
    const answer = resolve(request)
    return {
      summary: summarizeRosterCombat(answer, unavailable),
      kills: Object.fromEntries(
        SUMMARY_PHASES.flatMap((phase) => {
          const result = answer[phase]?.result
          return result ? [[phase, result.kills]] : []
        }),
      ),
      ignored: Object.keys(adjustments).length ? ignoredAdjustments(adjustments, matchup.scenario) : [],
    }
  } catch (error) {
    return failedPairing(error instanceof Error ? error.message : String(error))
  }
}

/** A pairing no phase of which was calculated, for one reason. */
export function failedPairing(error: string): RosterPairing {
  return { summary: { ranged: { error }, melee: { error }, combined: { error } }, kills: {}, ignored: [] }
}
