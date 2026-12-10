import { useQueries } from '@tanstack/react-query'
import { listFaction } from '../shared/listFaction'
import { factionQuery, type factionIndexQuery, type QueryData } from './queries'

export type IndexedFaction = NonNullable<QueryData<typeof factionIndexQuery>>['factions'][number]

/**
 * The faction of each saved list on `catalogueIds`: its faction index entry, or for a book the index leaves out, such as
 * a base edition's bare book ID, the entry `listFaction` files it under once the server has read the exact book, the
 * read the list's own page makes. Nothing is read before `index` arrives, which a caller may pass as an empty list while it
 * loads.
 */
export function useListFactions(index: { factions: readonly IndexedFaction[] } | null | undefined, catalogueIds: Iterable<string>) {
  const listed = new Map(index?.factions.map((faction) => [faction.id, faction]))
  const unlisted = listed.size ? [...new Set(catalogueIds)].filter((id) => !listed.has(id)) : []
  const reads = useQueries({ queries: unlisted.map((id) => factionQuery(id)) })
  const found = new Map(unlisted.map((id, at) => [id, reads[at]!] as const))
  return {
    factionOf: (catalogueId: string): IndexedFaction | undefined => {
      const read = found.get(catalogueId)?.data ?? null
      return listFaction(listed, catalogueId, read) ?? read ?? undefined
    },
    /** Whether the server is still reading the book of a list on `catalogueId` that the index leaves out. */
    pending: (catalogueId: string) => found.get(catalogueId)?.isPending ?? false,
  }
}
