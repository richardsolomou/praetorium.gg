import { countBy, remember } from '../core/collections'
import { datasheetSlugFor } from '../core/datasheetSlug'
import { routeSlug } from '../core/slug'
import { plainDashes } from '../core/text'
import type { LoadedCatalogue } from '../shared/catalogueIndex'
import { vsReferenceUnitsIn, vsUnitName } from '../shared/vsDataOffers'
import { frozenNameIn } from './vsDataPoints'

const slugs = new WeakMap<LoadedCatalogue, Map<string, ReadonlyMap<string, string>>>()

/**
 * The page address of each reference datasheet a book prints where the catalogue holds no BSData books
 * (`vsReferenceUnitsIn`), by entry ID, as the compiled catalogue routes its pages and search links them. No catalogue tree
 * slugs these pages, so each goes by the name the frozen map keeps for its entry ID, so an address a player saved still
 * opens it whatever VS Data now calls it, else by its name with plain hyphens, as its page prints it; told apart by its
 * entry ID where another page in its book shares the name (`datasheetSlugFor`), as a tree's are.
 */
export function vsReferenceSlugsIn(loaded: LoadedCatalogue, catalogueId: string): ReadonlyMap<string, string> {
  const byBook = remember(slugs, loaded, () => new Map<string, ReadonlyMap<string, string>>())
  return remember(byBook, catalogueId, () => {
    const frozenName = frozenNameIn(loaded.edition?.id ?? loaded.servedEdition?.id)
    const pages = vsReferenceUnitsIn(loaded, catalogueId).map(({ entryId, unit }) => ({
      entryId,
      base: routeSlug(frozenName(entryId) ?? plainDashes(vsUnitName(unit))),
    }))
    const named = countBy(pages, (page) => page.base)
    return new Map(pages.map(({ entryId, base }) => [entryId, datasheetSlugFor(base, entryId, (named.get(base) ?? 0) > 1)]))
  })
}
