import type { z } from 'zod'
import type { rosterCombatantsSchema } from '../contracts/combatCalculation'
import type { LoadedCatalogue } from './catalogueIndex'
import type { LoadedRules } from './rules'
import { choicePicksOf, foughtCombatant, readableCombatant, rosterProjectionCache } from './rosterCombatRules'
import { rosterDatasheetSelections } from './rosterDatasheetContext'
import { foughtList } from './rosterDetachments'
import type { VsDataUnits } from './vsData'
import { withVsDataSaves } from './vsDataSaves'

export function rosterCombatants(catalogue: LoadedCatalogue, rules: LoadedRules | null, input: z.infer<typeof rosterCombatantsSchema>) {
  // Filtered to the Detachments the list buys once, with selections prepared from it, which every unit reuses.
  const fought = foughtList(catalogue, input)
  const prepared = rosterDatasheetSelections(catalogue, fought)
  const cache = rosterProjectionCache()
  return input.pickIndices.map((pickIndex) => {
    const combatant = foughtCombatant(catalogue, rules, { ...fought, pickIndex }, prepared, { cache })
    return combatant && { ...readableCombatant(combatant), ...choicePicksOf(combatant, catalogue) }
  })
}

/**
 * The simulator's catalogue read of a list's units with VS Data's saves joined, as a battle's army reads them where the
 * battle froze none (`battleCombatants`), and as a backfilled freeze must read them alike (`combatFreezeBackfill`).
 */
export const servedRosterCombatants = (
  catalogue: LoadedCatalogue,
  rules: LoadedRules | null,
  units: VsDataUnits | null | undefined,
  input: z.infer<typeof rosterCombatantsSchema>,
) => rosterCombatants(catalogue, rules, input).map((combatant) => combatant && withVsDataSaves(combatant, units))
