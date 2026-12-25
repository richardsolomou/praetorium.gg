import { bareBookId } from '../core/bareBookId'
import { z } from 'zod'
import { uniqueBy } from '../core/collections'
import { routeSlug } from '../core/slug'
import type { LoadedCatalogue } from '../shared/catalogueIndex'
import { listPriceOf, nonMatchedPlayKindIn } from '../shared/catalogueUnit'
import { combatUnitsFor } from '../shared/combatUnits'
import { factionIndexFor } from '../shared/factionReferences'
import type { LoadedRules } from '../shared/rules'
import { vsFrozenDatasheetName } from '../shared/vsDataNames'
import { vsReferenceUnitsIn, vsUnitName } from '../shared/vsDataOffers'
import { legacyImportIds } from './legacyNames'
import { frozenNameIn } from './vsDataPoints'
import { vsReferenceSlugsIn } from './vsReferencePages'
import rawCollectionDatasheets from '../../catalogue/legacy-ids/collection-datasheets.json' with { type: 'json' }

/** By book ID in its shelf's order, frozen from the BSData tree and only added to. */
export const collectionDatasheetsSchema = z.object({
  format: z.literal('praetorium.collection-datasheets.v1'),
  books: z.record(z.string(), z.array(z.string())),
})

const filed = collectionDatasheetsSchema.parse(rawCollectionDatasheets).books

type Shelves = ReturnType<typeof combatUnitsFor>

/**
 * Each datasheet stays under the entry ID players saved it by: a book's frozen BSData entries as VS Data still reads
 * them, then each other unit VS Data prints a page for in the book; one VS Data no longer reads is a datasheet from
 * earlier rules.
 */
export function collectionUnitsFor(loaded: LoadedCatalogue, rules: LoadedRules | null, catalogueIds?: ReadonlySet<string>): Shelves {
  const frozenName = frozenNameIn(loaded.edition?.id ?? loaded.servedEdition?.id)
  const { factions } = factionIndexFor(loaded, rules, catalogueIds)
  return factions.map((book) => {
    const slugs = vsReferenceSlugsIn(loaded, book.id)
    // An entry the book prints its own page for opens that page, as Black Templars' two Emperor's Champions do; any
    // other opens the first page the book prints for the unit.
    const pages = new Map<string, string | undefined>()
    const referenced = vsReferenceUnitsIn(loaded, book.id)
    for (const { entryId, unit } of referenced) if (!pages.has(unit.id)) pages.set(unit.id, slugs.get(entryId))
    const frozen = filed[bareBookId(book.id)] ?? []
    // A unit no frozen entry reads as, such as one a release added since, follows the frozen entries under the ID its
    // page prints by, so they keep their IDs and order.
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

/** No collection holds a unit only VS Data defines (`vs`). */
export const collectionShelvesOf = (shelves: Shelves): Shelves =>
  shelves.map((shelf) => ({ ...shelf, units: shelf.units.filter((unit) => !unit.vs) }))

/**
 * With a BSData tree, a unit only VS Data defines groups under earlier rules, but list_units gives its ID and an MCP
 * write saves it, so a wish or counts-as link to it keeps the simulator's name.
 */
export const collectionNamesOf = (collection: Shelves, simulator: Shelves) =>
  new Map([...simulator, ...collection].flatMap(({ units }) => units.map(({ id, name }) => [id, name] as const)))
