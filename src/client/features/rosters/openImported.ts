import type { QueryClient } from '@tanstack/react-query'
import { factionQuery, playerDefaultsQuery, rosterBootstrapQuery, setupPriceQuery } from '../../queries'
import { importedSetup, type MatchedImport } from './importedSetup'
import { normalisePicks } from './rosterPicks'

const HELD = { staleTime: 'static' } as const

/** What the builder reads of an import beside the list itself: its price with unit limits, and its faction. */
async function importedReads(queryClient: QueryClient, imported: MatchedImport) {
  const defaults = await queryClient.query({ ...playerDefaultsQuery(), ...HELD })
  const setup = importedSetup(imported, defaults.battleSize)
  const [price, faction] = await Promise.all([
    queryClient.query({ ...setupPriceQuery(setup, normalisePicks(imported.units), true), ...HELD }),
    queryClient.query({ ...factionQuery(imported.catalogueId), ...HELD }),
  ])
  return { price, faction }
}

/** Reads it while the player checks the review, so saving waits for none of it. Opening the list reads what fails here. */
export const prepareImported = (queryClient: QueryClient, imported: MatchedImport) =>
  void importedReads(queryClient, imported).catch(() => {})

/**
 * Opens the list from what its save left on this device: its page then shows it at once and checks it against the
 * service behind that (`loadRoster`). Without that copy or its price the page reads the list as any other.
 */
export async function seedImported(queryClient: QueryClient, id: string, imported: MatchedImport) {
  try {
    const { price, faction } = await importedReads(queryClient, imported)
    if (!price || !faction) return
    const { justSavedBootstrap } = await import('../../offline/rosterFunctions')
    const opened = await justSavedBootstrap(id, { price, faction })
    if (opened) queryClient.setQueryData(rosterBootstrapQuery(id).queryKey, opened)
  } catch {
    // The page reads the list itself.
  }
}
