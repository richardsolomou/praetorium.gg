import type { z } from 'zod'
import type { rosterCombatantsSchema } from '../contracts/combatCalculation'
import type { LoadedCatalogue } from './catalogueIndex'
import type { LoadedRules } from './rules'
import { choicePicksOf, foughtCombatant, readableCombatant, rosterProjectionCache } from './rosterCombatRules'
import { rosterDatasheetSelections } from './rosterDatasheetContext'
import { foughtList } from './rosterDetachments'
import type { VsDataUnits } from './vsData'
import { withVsDataSaves } from './vsDataSaves'
import { completeSteps, type Steps } from './steps'

type RosterCombatant = ReturnType<typeof readableCombatant<NonNullable<ReturnType<typeof foughtCombatant>>>> &
  ReturnType<typeof choicePicksOf>

/** `rosterCombatants` a unit per step: a whole list takes long enough to hold the server's other requests. */
export function* rosterCombatantSteps(
  catalogue: LoadedCatalogue,
  rules: LoadedRules | null,
  input: z.infer<typeof rosterCombatantsSchema>,
): Steps<(RosterCombatant | null)[]> {
  // Filtered to the Detachments the list buys once, with selections prepared from it, which every unit reuses.
  const fought = foughtList(catalogue, input)
  const prepared = rosterDatasheetSelections(catalogue, fought)
  const cache = rosterProjectionCache()
  const combatants: (RosterCombatant | null)[] = []
  for (const pickIndex of input.pickIndices) {
    yield
    const combatant = foughtCombatant(catalogue, rules, { ...fought, pickIndex }, prepared, { cache })
    combatants.push(combatant && { ...readableCombatant(combatant), ...choicePicksOf(combatant, catalogue) })
  }
  return combatants
}

export const rosterCombatants = (...input: Parameters<typeof rosterCombatantSteps>) => completeSteps(rosterCombatantSteps(...input))

/**
 * The simulator's catalogue read of a list's units with VS Data's saves joined, as a battle's army reads them where the
 * battle froze none (`battleCombatants`), and as a backfilled freeze must read them alike (`combatFreezeBackfill`).
 */
export function* servedRosterCombatantSteps(
  catalogue: LoadedCatalogue,
  rules: LoadedRules | null,
  units: VsDataUnits | null | undefined,
  input: z.infer<typeof rosterCombatantsSchema>,
) {
  const combatants = yield* rosterCombatantSteps(catalogue, rules, input)
  return combatants.map((combatant) => combatant && withVsDataSaves(combatant, units))
}

export const servedRosterCombatants = (...input: Parameters<typeof servedRosterCombatantSteps>) =>
  completeSteps(servedRosterCombatantSteps(...input))
