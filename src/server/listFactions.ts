import { byId, remember } from '../core/collections'
import { catalogueEditionId, editionFamilyId } from '../core/catalogueEdition'
import { listFaction } from '../shared/listFaction'
import { app } from './app'

type Indexed = NonNullable<Awaited<ReturnType<ReturnType<typeof app>['factionIndexFor']>>>['factions'][number]

/**
 * A bare book ID the index leaves out, such as a base edition's, takes the entry `listFaction` files that book under;
 * an edition-qualified one is on a retired rules version, which reading would build whole, so it stays unnamed.
 */
export async function listFactionsFor(indexed: ReadonlyMap<string, Indexed>, catalogueIds: Iterable<string>) {
  const unlisted = [...new Set(catalogueIds)].filter((id) => !indexed.has(id) && !catalogueEditionId(id))
  const found = new Map(await Promise.all(unlisted.map(async (id) => [id, await app().factionFor(id)] as const)))
  return (catalogueId: string) => {
    const read = found.get(catalogueId)
    return listFaction(indexed, catalogueId, read) ?? read ?? undefined
  }
}

const listed = new WeakMap<readonly Indexed[], ReadonlyMap<string, Indexed>>()

/**
 * The Faction and Rules version filters read a list through this, so a list on a bare book ID the index leaves out
 * falls under the version it reads as.
 */
export async function listedFactions(factions: readonly Indexed[]): Promise<ReadonlyMap<string, Indexed>> {
  const known = listed.get(factions)
  if (known) return known
  const indexed = byId(factions)
  const bare = [...new Set(factions.map(({ id }) => editionFamilyId(id)))].filter((id) => !indexed.has(id))
  const filed = await Promise.all(bare.map(async (id) => [id, listFaction(indexed, id, await app().factionFor(id))] as const))
  const found = new Map([...indexed, ...filed.flatMap(([id, faction]) => (faction ? [[id, faction] as const] : []))])
  // Two first reads at once answer with one map.
  return remember(listed, factions, () => found)
}
