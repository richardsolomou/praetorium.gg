import type { z } from 'zod'
import type { rosterCombatantsSchema } from '../contracts/combatCalculation'
import type { LoadedCatalogue } from './catalogueIndex'
import type { LoadedRules } from './rules'
import { readableCombatant, rosterCombatant, rosterProjectionCache } from './rosterCombatRules'
import { rosterDatasheetSelections } from './rosterDatasheetContext'
import { foughtList } from './rosterDetachments'

export function rosterCombatants(catalogue: LoadedCatalogue, rules: LoadedRules | null, input: z.infer<typeof rosterCombatantsSchema>) {
  // Prepared under the Detachments the list buys, as `rosterCombatant` projects each unit, so every unit reuses them.
  const fought = foughtList(catalogue, input)
  const prepared = rosterDatasheetSelections(catalogue, fought)
  const cache = rosterProjectionCache()
  return input.pickIndices.map((pickIndex) => {
    const combatant = rosterCombatant(catalogue, rules, { ...fought, pickIndex }, prepared, { cache })
    return combatant && readableCombatant(combatant)
  })
}
