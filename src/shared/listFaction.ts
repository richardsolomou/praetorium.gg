import { editionCatalogueId } from '../core/catalogueEdition'

/**
 * The faction index entry a saved list on `catalogueId` is filed under, so it reads, filters and groups as a list on the
 * index's own book does.
 *
 * The index lists only the books a player picks from, which leaves out each base edition's bare book IDs; a list moved
 * off a retired rules version keeps one. `found` is the server's own lookup of the list's exact book (`factionFor`), and
 * a bare book is filed under the entry that names the same book on the rules version `found` reads.
 */
export function listFaction<F extends { id: string }>(
  listed: ReadonlyMap<string, F>,
  catalogueId: string,
  found?: { id: string; edition?: { id: string } | null } | null,
): F | undefined {
  return listed.get(catalogueId) ?? (found?.edition ? listed.get(editionCatalogueId(found.edition.id, found.id)) : undefined)
}
