import type { AttachmentIndex } from '../core/attach'
import { cachedIn, remember } from '../core/collections'
import { bookIdsOf, type LoadedCatalogue } from './catalogueIndex'
import { vsAttachmentsOf } from './vsDataAttachments'
import { vsUnitName } from './vsDataOffers'

const bookIndexes = new WeakMap<LoadedCatalogue, Map<string, AttachmentIndex>>()
const heldBooks = new WeakMap<LoadedCatalogue, ReadonlySet<string>>()

/** Without its rules version's prefix. */
const bookOf = (catalogueId: string) => catalogueId.slice(catalogueId.indexOf('~') + 1)
const booksIn = (loaded: LoadedCatalogue) => remember(heldBooks, loaded, () => new Set([...bookIdsOf(loaded)].map(bookOf)))

/**
 * In the current rules version each datasheet's record is the one its book names (`vs.saved.unit`),
 * as a datasheet several books share is a different unit in each, and a `vs:<unit>` only VS Data
 * defines is named as the list names it (`vsUnitName`); elsewhere they are the served catalogue's.
 */
export function attachmentIndexFor(loaded: LoadedCatalogue, catalogueId: string): AttachmentIndex {
  const roster = loaded.vsRoster
  const definitions = loaded.vs?.definitions
  const bookId = bookOf(catalogueId)
  // A book the catalogue doesn't hold reads the served records, so no ID a request makes up is
  // cached; a book may be held prefixed (`mfm-1-7~<book>`) or bare, and a list names it either way.
  if (!roster || !definitions || !booksIn(loaded).has(bookId)) return { attachments: loaded.attachments }
  return cachedIn(bookIndexes, loaded, bookId, () => {
    const book = `${bookId}/`
    const held = Object.entries(roster.units)
    // Keys every book shares come first, so a book's own key overrides them.
    const shared = new Map(held.flatMap(([key, unit]) => (unit && !key.includes('/') ? [[key, unit] as const] : [])))
    const keyed = new Map(shared)
    for (const [key, unit] of held) {
      if (!key.startsWith(book)) continue
      // A book key with no unit says this book's datasheet is no VS Data unit, so no shared record
      // stands for it.
      if (unit) keyed.set(key.slice(book.length), unit)
      else keyed.delete(key.slice(book.length))
    }
    const unnamed = (unit: string) => {
      const definition = definitions.get('unit', unit)
      return definition && !definitions.unavailable.has(unit) ? vsUnitName(definition) : undefined
    }
    // A list admits a host as the unit its record names, not another the book fields under the same
    // name, as the Sisters' book fields the Imperial Agents' Sanctifiers beside its own.
    const detachments = new Map(Object.entries(roster.detachments))
    return { attachments: vsAttachmentsOf(definitions, shared, detachments, () => undefined, keyed, unnamed, true) }
  })
}
