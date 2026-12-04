import { referenceCatalogue } from '../../src/server/canonicalCatalogue'
import { catalogueEditionLoaders } from '../../src/server/catalogueEditions'
import type { CombatCatalogues } from '../../src/server/combatTools'
import { referenceCorpusFor } from '../../src/server/referenceCorpus'
import type { LoadedRules } from '../../src/shared/rules'
import type { LoadedCatalogue } from '../../src/shared/catalogueIndex'
import { currentFactionIdsOf } from '../../src/shared/factionReferences'

/**
 * Where the simulator reads catalogues and reference units from a snapshot a script loaded, so a script fields
 * reference units without starting the server.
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
  const catalogues: CombatCatalogues = {
    catalogueFor: async (id) => editions.catalogueFor(id),
    rulesFor: async (id) => editions.rulesFor(id),
    combatUnitsFor: async () => editions.combatUnits(),
    currentFactionIds: async () => currentFactionIdsOf(editions.factions()?.factions ?? []),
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
