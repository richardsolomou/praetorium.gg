import { z } from 'zod'
import { uniqueBy } from '../core/collections'
import { routeSlug } from '../core/slug'
import type { LoadedCatalogue } from '../shared/catalogueIndex'
import { listPriceOf, nonMatchedPlayKindIn } from '../shared/catalogueUnit'
import { combatUnitsFor } from '../shared/combatUnits'
import { factionIndexFor } from '../shared/factionReferences'
import type { LoadedRules } from '../shared/rules'
import { vsFrozenDatasheetName } from '../shared/vsDataNames'
import { holdsNoBsdataBooks, vsReferenceUnitsIn, vsUnitName } from '../shared/vsDataOffers'
import { legacyImportIds } from './legacyNames'
import { frozenNameIn } from './vsDataPoints'
import { vsReferenceSlugsIn } from './vsReferencePages'
import rawCollectionDatasheets from '../../catalogue/legacy-ids/collection-datasheets.json' with { type: 'json' }

/** The datasheets a collection files under each book, by book ID in its shelf's order, frozen from the BSData tree and only added to. */
export const collectionDatasheetsSchema = z.object({
  format: z.literal('praetorium.collection-datasheets.v1'),
  books: z.record(z.string(), z.array(z.string())),
})

const filed = collectionDatasheetsSchema.parse(rawCollectionDatasheets).books

/** The simulator's shelves, each unit as the collection reads it. */
type Shelves = ReturnType<typeof combatUnitsFor>

/**
 * The datasheets a collection and a wishlist can hold, by book, as `collectionDatasheets` reads them: each under the entry
 * ID players saved it by. With a BSData tree these are the simulator's shelves without the units only VS Data defines, as
 * they always were. A catalogue that holds no BSData books has no datasheet on those shelves that a VS pick doesn't field,
 * so each book's are the ones the tree filed under it (`scripts/freezeCollectionDatasheets.ts`), as VS Data still reads
 * them there, named as the tree named them and linked to the page the book prints for their unit, then each other unit VS
 * Data prints a page for in the book. A saved entry keeps its book, name and counts whichever the snapshot holds, and one
 * VS Data no longer reads is a datasheet from earlier rules with or without the tree.
 */
export function collectionUnitsFor(loaded: LoadedCatalogue, rules: LoadedRules | null, catalogueIds?: ReadonlySet<string>): Shelves {
  if (!holdsNoBsdataBooks(loaded)) return collectionShelvesOf(combatUnitsFor(loaded, rules, catalogueIds))
  const frozenName = frozenNameIn(loaded.edition?.id ?? loaded.servedEdition?.id)
  const { factions } = factionIndexFor(loaded, rules, catalogueIds)
  return factions.map((book) => {
    const slugs = vsReferenceSlugsIn(loaded, book.id)
    // An entry the book prints its own page for opens that page, as Black Templars' two Emperor's Champions open theirs;
    // any other entry ID the book files a unit under opens the first page it prints for the unit, its own entry's.
    const pages = new Map<string, string | undefined>()
    const referenced = vsReferenceUnitsIn(loaded, book.id)
    for (const { entryId, unit } of referenced) if (!pages.has(unit.id)) pages.set(unit.id, slugs.get(entryId))
    const frozen = filed[book.id.slice(book.id.indexOf('~') + 1)] ?? []
    // A unit VS Data offers the book that no frozen entry reads as, as one a release adds after the tree was retired,
    // follows the frozen entries under the entry ID its page prints by, a `vs:` one for a unit only VS Data defines, so
    // the frozen entries keep their IDs and order.
    const held = new Set(frozen.flatMap((entryId) => loaded.vs?.saved.unit(book.id, entryId) ?? []))
    const added = uniqueBy(
      referenced.filter(({ unit }) => !held.has(unit.id)),
      ({ unit }) => unit.id,
    ).map(({ entryId }) => entryId)
    const units = [...frozen, ...added].flatMap((entryId) => {
      const id = loaded.vs?.saved.unit(book.id, entryId)
      const unit = id ? loaded.vs?.definitions.get('unit', id) : undefined
      if (!unit) return []
      const name = frozenName(entryId) ?? vsUnitName(unit)
      const appName = vsFrozenDatasheetName(loaded, book.id, entryId, legacyImportIds.datasheetNames)
      const nonMatchedPlay = nonMatchedPlayKindIn(loaded, book.id, entryId)
      return [
        {
          id: entryId,
          // A unit the book prints no page for gets an address from its name, so its link stays stable until a page prints.
          slug: slugs.get(entryId) ?? pages.get(unit.id) ?? routeSlug(name),
          name,
          ...(appName && appName !== name ? { appName } : {}),
          ...(nonMatchedPlay ? { nonMatchedPlay } : {}),
          points: listPriceOf(loaded, book.id, entryId),
        },
      ]
    })
    return { catalogueId: book.id, name: book.displayName, units }
  })
}

/** The simulator's shelves without the units only VS Data defines (`vs`), which no collection holds. */
export const collectionShelvesOf = (shelves: Shelves): Shelves =>
  shelves.map((shelf) => ({ ...shelf, units: shelf.units.filter((unit) => !unit.vs) }))

/**
 * Each datasheet's name by entry ID, as a collection names it. With a BSData tree, a unit only VS Data defines groups under
 * earlier rules, but list_units gives its ID and an MCP write saves it, so a wish or counts-as link to it keeps the
 * simulator's name.
 */
export const collectionNamesOf = (collection: Shelves, simulator: Shelves) =>
  new Map([...simulator, ...collection].flatMap(({ units }) => units.map(({ id, name }) => [id, name] as const)))
