import type { z } from 'zod'
import type { rosterCombatantsSchema } from '../contracts/combatCalculation'
import type { LoadedCatalogue } from './catalogueIndex'
import type { LoadedRules } from './rules'
import { foughtCombatant, readableCombatant, rosterProjectionCache } from './rosterCombatRules'
import { rosterDatasheetSelections } from './rosterDatasheetContext'
import { foughtList } from './rosterDetachments'

export function rosterCombatants(catalogue: LoadedCatalogue, rules: LoadedRules | null, input: z.infer<typeof rosterCombatantsSchema>) {
  // Filtered to the Detachments the list buys once, with selections prepared from it, which every unit reuses.
  const fought = foughtList(catalogue, input)
  const prepared = rosterDatasheetSelections(catalogue, fought)
  const cache = rosterProjectionCache()
  return input.pickIndices.map((pickIndex) => {
    const combatant = foughtCombatant(catalogue, rules, { ...fought, pickIndex }, prepared, { cache })
    return combatant && readableCombatant(combatant)
  })
}
