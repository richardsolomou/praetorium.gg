import { combatOpenings, type CombatPhase, type CombatResult } from './combat'
import type { CombatAdjustments } from './combatAdjustments'
import {
  combatMatchup,
  resolveCombatRequest,
  strongestWeaponPreferences,
  type CombatAnswer,
  type CombatantSnapshot,
  type CombatRequest,
} from './combatMatchup'
import { combatRetaliations } from './combatRetaliation'

/** Plain data, so a worker can settle it. */
export type UnsettledMatchup = {
  attacker: CombatantSnapshot
  defender: CombatantSnapshot
  adjustments: CombatAdjustments
  weaponModes: Record<string, string>
  excluded: Record<CombatPhase, string[]>
  /** Bounds each calculation, not the matchup. */
  maxWork: number
}
export type SettledMatchup = {
  preferences: Record<string, string>
  answer: CombatAnswer
  retaliations: ReturnType<typeof combatRetaliations>
}

/** Every calculation one matchup takes: each weapon choice left open takes the option that does most, then both phases resolve. */
export async function settledMatchup(matchup: UnsettledMatchup): Promise<SettledMatchup> {
  const { attacker, defender, adjustments, weaponModes, excluded, maxWork } = matchup
  const openings = combatOpenings()
  const resolve = (request: CombatRequest) => resolveCombatRequest(request, maxWork, openings)
  const preferences = await strongestWeaponPreferences(
    attacker,
    defender,
    { preferences: weaponModes, excluded, allocation: [] },
    adjustments,
    async (requests) => requests.map(resolve),
  )
  const answer = resolve(combatMatchup(attacker, defender, { preferences, excluded, allocation: [] }).request(adjustments))
  const struck: CombatResult | undefined = answer.melee?.result
  return { preferences, answer, retaliations: struck ? combatRetaliations(attacker, defender, struck, { maxWork }) : [] }
}
