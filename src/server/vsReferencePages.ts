import { datasheetPageSlugs, type LoadedCatalogue } from '../shared/catalogueIndex'

/**
 * The page address of each reference datasheet a book prints where the catalogue holds no BSData books
 * (`vsReferenceUnitsIn`), by entry ID, as the compiled catalogue routes its pages and search links them. These are the
 * slugs the book's picker and roster discovery name the same units by (`datasheetSlug`), from the one reading of its
 * datasheets' frozen names and their collisions in the book.
 */
export const vsReferenceSlugsIn = (loaded: LoadedCatalogue, catalogueId: string): ReadonlyMap<string, string> =>
  datasheetPageSlugs(loaded, catalogueId)
