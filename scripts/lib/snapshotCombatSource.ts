import { referenceCatalogue } from '../../src/server/canonicalCatalogue'
import { catalogueEditionLoaders } from '../../src/server/catalogueEditions'
import type { CombatCatalogues } from '../../src/server/combatTools'
import { referenceCorpusFor } from '../../src/server/referenceCorpus'
import { vsDataUnitsOf } from '../../src/server/servedVsData'
import { vsDataSummariesSteps } from '../../src/server/vsDataSummaries'
import type { LoadedRules } from '../../src/shared/rules'
import type { LoadedCatalogue } from '../../src/shared/catalogueIndex'
import { currentFactionIdsOf } from '../../src/shared/factionReferences'
import { completeSteps } from '../../src/shared/steps'

/**
 * Where the simulator reads catalogues, VS Data and reference units from a snapshot a script loaded, so a script
 * fields reference units without starting the server or reaching its database.
 */
export function snapshotCombatSource(directory: string, catalogue: LoadedCatalogue, rules: LoadedRules | null) {
  const editions = catalogueEditionLoaders(
    directory,
    () => catalogue,
    () => rules,
  )
  const canonical = editions.canonicalCatalogue(
    referenceCatalogue(
      directory,
      () => catalogue,
      () => rules,
    ),
  )
  // The server reads these through its app, which needs a database; the snapshot holds the same files.
  const summaries = completeSteps(vsDataSummariesSteps(directory, canonical?.ruleDocuments ?? rules?.ruleDocuments ?? []))
  const catalogues: CombatCatalogues = {
    catalogueFor: async (id) => editions.catalogueFor(id),
    rulesFor: async (id) => editions.rulesFor(id),
    combatUnitsFor: async () => editions.combatUnits(),
    currentFactionIds: async () => currentFactionIdsOf(editions.factions()?.factions ?? []),
    vsDataUnits: async (id) => vsDataUnitsOf(summaries, id),
  }
  const corpus = referenceCorpusFor({
    canonicalCatalogue: () => canonical,
    catalogue: () => catalogue,
    rules: () => rules,
    factions: editions.factions()?.factions,
  })
  if (!corpus) throw new Error(`No reference corpus could be built from ${directory}`)
  return { catalogues, corpus }
}
