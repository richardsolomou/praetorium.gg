import type { CombatAdjustments } from '../core/combatAdjustments'
import type { CombatantSnapshot, CombatMatchupChoices } from '../core/combatMatchup'
import { compareText } from '../core/text'

/**
 * A digest of everything a matchup's weapon choices and result are worked out from. The screen takes a result the server
 * worked out ahead only where both hold the same one, so a unit that reads differently there is calculated as it stands.
 */
export async function matchupInputs(
  attacker: CombatantSnapshot,
  defender: CombatantSnapshot,
  { preferences, excluded, allocation }: CombatMatchupChoices,
  adjustments: CombatAdjustments,
) {
  const inputs = JSON.stringify([
    attacker,
    defender,
    Object.entries(preferences).toSorted(([left], [right]) => compareText(left, right)),
    excluded.ranged,
    excluded.melee,
    allocation,
    adjustments,
  ])
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(inputs))
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('')
}
