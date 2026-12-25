import { datasheetPageSlugs, type LoadedCatalogue } from '../shared/catalogueIndex'

/**
 * By entry ID, where the catalogue holds no BSData books: the slugs the book's picker and roster discovery name the
 * same units by (`datasheetSlug`), so every surface links one address.
 */
export const vsReferenceSlugsIn = (loaded: LoadedCatalogue, catalogueId: string): ReadonlyMap<string, string> =>
  datasheetPageSlugs(loaded, catalogueId)
