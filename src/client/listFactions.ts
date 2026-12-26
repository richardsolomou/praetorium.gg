import { useQueries } from '@tanstack/react-query'
import { listFaction } from '../shared/listFaction'
import { factionQuery, type factionIndexQuery, type QueryData } from './queries'

export type IndexedFaction = NonNullable<QueryData<typeof factionIndexQuery>>['factions'][number]

/**
 * A book the index leaves out, such as a base edition's bare ID, takes the entry `listFaction` files it under; nothing
 * is read before `index` arrives.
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
    pending: (catalogueId: string) => found.get(catalogueId)?.isPending ?? false,
  }
}
