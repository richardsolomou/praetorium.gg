import type { AttachmentIndex } from '../core/attach'
import { cachedIn, remember } from '../core/collections'
import { bookIdsOf, type LoadedCatalogue } from './catalogueIndex'
import { vsAttachmentsOf } from './vsDataAttachments'
import { vsUnitName } from './vsDataOffers'

const bookIndexes = new WeakMap<LoadedCatalogue, Map<string, AttachmentIndex>>()
const heldBooks = new WeakMap<LoadedCatalogue, ReadonlySet<string>>()

/** A book's ID without its rules version's prefix. */
const bookOf = (catalogueId: string) => catalogueId.slice(catalogueId.indexOf('~') + 1)
/** The books a catalogue holds, each by its ID without a rules version’s prefix. */
const booksIn = (loaded: LoadedCatalogue) => remember(heldBooks, loaded, () => new Set([...bookIdsOf(loaded)].map(bookOf)))

/**
 * The attachment records a list of `catalogueId` checks its attachments against. In the current rules version, each
 * datasheet's VS Data record is the one its book names (`vs.saved.unit`): its book's own key before the shared one, as a
 * datasheet several books share stands for a different unit in each. A unit only VS Data defines, held as `vs:<unit>`,
 * has its record too, and is named as the list names it (`vsUnitName`) wherever a record names it as a host. Elsewhere,
 * and in an earlier rules version, they are the served catalogue's.
 */
export function attachmentIndexFor(loaded: LoadedCatalogue, catalogueId: string): AttachmentIndex {
  const roster = loaded.vsRoster
  const definitions = loaded.vs?.definitions
  const bookId = bookOf(catalogueId)
  // A book the catalogue doesn't hold reads the served records, built for no ID a request makes up, so none is cached.
  // The catalogue may hold a book under its rules version's prefix (`mfm-1-7~<book>`) or bare, and a list names it
  // either way.
  if (!roster || !definitions || !booksIn(loaded).has(bookId)) return { attachments: loaded.attachments }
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
    // Each record says which units its host names stand for, so a list admits a host as the unit its record names, not as
    // another the book fields under the same name, as the Sisters' book fields the Imperial Agents' Sanctifiers beside its own.
    // No catalogue datasheet names a unit, so each is named as the list names it.
    const detachments = new Map(Object.entries(roster.detachments))
    return { attachments: vsAttachmentsOf(definitions, shared, detachments, () => undefined, keyed, unnamed, true) }
  })
}
