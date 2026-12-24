import type { QueryClient } from '@tanstack/react-query'
import { factionQuery, playerDefaultsQuery, setupPriceQuery } from '../../queries'
import { importedSetup, type MatchedImport } from './importedSetup'
import { normalisePicks } from './rosterPicks'

/**
 * Reads what the builder shows of an import beside the list itself, its price and its faction, while the player checks the
 * review. The save leaves the list on this device (`projectLocalState`), so with these the builder opens at once; it asks
 * for whatever failed here itself.
 */
export async function prepareImported(queryClient: QueryClient, imported: MatchedImport) {
  await Promise.all([
    queryClient.query(factionQuery(imported.catalogueId)),
    // As the builder asks for an owner's list, so it opens on this answer.
    queryClient
      .query({ ...playerDefaultsQuery(), staleTime: 'static' })
      .then(({ battleSize }) =>
        queryClient.query(setupPriceQuery(importedSetup(imported, battleSize), normalisePicks(imported.units), true)),
      ),
  ])
}
