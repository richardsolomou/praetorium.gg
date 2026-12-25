import { editionCatalogueId } from '../core/catalogueEdition'

/**
 * The index lists only the books a player picks from, not each base edition's bare book IDs;
 * `found` is the server's lookup of the list's exact book (`factionFor`), and a bare book is filed
 * under the entry naming the same book on the rules version `found` reads.
 */
export function listFaction<F extends { id: string }>(
  listed: ReadonlyMap<string, F>,
  catalogueId: string,
  found?: { id: string; edition?: { id: string } | null } | null,
): F | undefined {
  return listed.get(catalogueId) ?? (found?.edition ? listed.get(editionCatalogueId(found.edition.id, found.id)) : undefined)
}
