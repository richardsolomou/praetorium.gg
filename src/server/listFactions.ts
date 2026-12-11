import { byId } from '../core/collections'
import { catalogueEditionId, editionFamilyId } from '../core/catalogueEdition'
import { listFaction } from '../shared/listFaction'
import { app } from './app'

type Indexed = NonNullable<Awaited<ReturnType<ReturnType<typeof app>['factionIndexFor']>>>['factions'][number]

/**
 * The faction a saved list on each of `catalogueIds` is named by, as its own page names it: its faction index entry, or
 * for a bare book ID the index leaves out, such as a base edition's, the entry `listFaction` files the exact book under
 * once the server has read it (`factionFor`).
 *
 * Each such ID is read once. An edition-qualified ID the index leaves out is on a retired rules version, which reading
 * would build whole, so it stays unnamed.
 */
export async function listFactionsFor(indexed: ReadonlyMap<string, Indexed>, catalogueIds: Iterable<string>) {
  const unlisted = [...new Set(catalogueIds)].filter((id) => !indexed.has(id) && !catalogueEditionId(id))
  const found = new Map(await Promise.all(unlisted.map(async (id) => [id, await app().factionFor(id)] as const)))
  return (catalogueId: string) => {
    const read = found.get(catalogueId)
    return listFaction(indexed, catalogueId, read) ?? read ?? undefined
  }
}

/**
 * The faction index keyed by every catalogue ID a list can be saved on: the index's own IDs, and each family's bare book
 * ID the index leaves out, under the entry `listFaction` files a list on it under. The Faction and Rules version filters
 * read a list through it, so a list on such an ID falls under the rules version it reads as, and the index keeps its
 * exclusion.
 */
export async function listedFactions(factions: readonly Indexed[]): Promise<ReadonlyMap<string, Indexed>> {
  const indexed = byId(factions)
  const bare = [...new Set(factions.map(({ id }) => editionFamilyId(id)))].filter((id) => !indexed.has(id))
  const filed = await Promise.all(bare.map(async (id) => [id, listFaction(indexed, id, await app().factionFor(id))] as const))
  return new Map([...indexed, ...filed.flatMap(([id, faction]) => (faction ? [[id, faction] as const] : []))])
}
