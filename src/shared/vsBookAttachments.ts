import { type CatalogueIndex, nameOf } from '../core/catalogue'
import { cachedIn, remember } from '../core/collections'
import type { LoadedCatalogue } from './catalogueIndex'
import { vsAttachmentsOf } from './vsDataAttachments'
import { holdsNoBsdataBooks, vsUnitName } from './vsDataOffers'
import { VS_ONLY_ENTRY } from './vsDataPoints'

const bookIndexes = new WeakMap<LoadedCatalogue, Map<string, CatalogueIndex>>()
const heldBooks = new WeakMap<CatalogueIndex, ReadonlySet<string>>()

/** A book's ID without its rules version's prefix. */
const bookOf = (catalogueId: string) => catalogueId.slice(catalogueId.indexOf('~') + 1)
/** The books an index holds, each by its ID without a rules version's prefix. */
const booksIn = (index: CatalogueIndex) => remember(heldBooks, index, () => new Set([...index.catalogues.keys()].map(bookOf)))

/**
 * The catalogue index a list of `catalogueId` checks its attachments against. In the current rules version, each
 * datasheet's VS Data record is the one its book names (`vs.saved.unit`): its book's own key before the shared one, as a
 * datasheet several books share stands for a different unit in each. A unit only VS Data defines, held as `vs:<unit>`,
 * has its record too, and is named as the list names it (`vsUnitName`) wherever a record names it as a host. With no
 * BSData books, every unit is named so, and decides its own bodyguard limits. Elsewhere, and in an earlier rules version,
 * it is the served index.
 */
export function attachmentIndexFor(loaded: LoadedCatalogue, catalogueId: string): CatalogueIndex {
  const roster = loaded.vsRoster
  const definitions = loaded.vs?.definitions
  const bookId = bookOf(catalogueId)
  if (!roster || !definitions) return loaded.index
  const treeless = holdsNoBsdataBooks(loaded)
  // A book the catalogue doesn't hold reads the served index, built for no ID a request makes up, so none is cached. The
  // index may hold a book under its rules version's prefix (`mfm-1-7~<book>`) or bare, and a list names it either way;
  // with no BSData books, the books are those the frozen book map files under a VS Data faction.
  if (!(treeless ? Object.hasOwn(roster.books, bookId) : booksIn(loaded.index).has(bookId))) return loaded.index
  return cachedIn(bookIndexes, loaded, bookId, () => {
    const book = `${bookId}/`
    const held = Object.entries(roster.units)
    // The datasheets, and the units only VS Data defines, by the keys every book shares; a book's own key comes after.
    const shared = new Map(held.flatMap(([key, unit]) => (unit && !key.includes('/') ? [[key, unit] as const] : [])))
    const keyed = new Map(shared)
    for (const [key, unit] of held) {
      if (!key.startsWith(book)) continue
      // A book key with no unit says this book's datasheet is no VS Data unit, so no shared record stands for it.
      if (unit) keyed.set(key.slice(book.length), unit)
      else keyed.delete(key.slice(book.length))
    }
    const unnamed = (unit: string) => {
      const definition = definitions.get('unit', unit)
      return definition && !definitions.unavailable.has(unit) ? vsUnitName(definition) : undefined
    }
    // A datasheet is named as the catalogue names it, or with no BSData books as the list names its unit (`vsUnitName`).
    const catalogueName = (entryId: string) => {
      if (treeless) {
        const unit = shared.get(entryId)
        return unit ? unnamed(unit) : undefined
      }
      const definition = loaded.index.definitions.get(entryId)
      return definition && nameOf(definition, loaded.index.definitions)
    }
    // Each record says which units its host names stand for, so a list admits a host as the unit its record names, not as
    // another the book fields under the same name, as the Sisters' book fields the Imperial Agents' Sanctifiers beside its own.
    const detachments = new Map(Object.entries(roster.detachments))
    const attachments = vsAttachmentsOf(definitions, shared, detachments, catalogueName, keyed, unnamed, true)
    // A unit only VS Data defines takes VS Data's bodyguard limits, as every unit it defines does.
    const onlyVs = held.flatMap(([key, unit]) => (unit && (treeless || key.startsWith(VS_ONLY_ENTRY)) ? (unnamed(unit) ?? []) : []))
    return { ...loaded.index, attachments, attachmentHosts: [...new Set([...(loaded.index.attachmentHosts ?? []), ...onlyVs])] }
  })
}
