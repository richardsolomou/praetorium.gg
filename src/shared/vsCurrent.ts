import type { VsDataDefinitions } from '../core/vsDataConstruction'
import { bareBookId } from '../core/bareBookId'
import { vsAttachmentView, type VsUnitAttachment } from './vsAttachmentView'
import { type VsRosterData, vsRosterDefinitions } from './vsDataLegality'
import { inBook } from './vsDataPoints'

/** How BSData names the copy of a Detachment it files in one book, before that book's ID. */
const BOOK_SCOPED = 'profile-detachment-option-'

/**
 * The VS Data IDs a saved list's BSData IDs read as through the frozen maps
 * (`catalogue/legacy-ids`), the one place a reader of `VsCurrent` meets a BSData ID; undefined for
 * an ID that reads as no VS Data record.
 */
export type VsSavedIds = {
  /** The book's own unit where the shared datasheet is another there. */
  unit(catalogueId: string, entryId: string): string | undefined
  faction(catalogueId: string): string | undefined
  detachment(id: string): string | undefined
  /** In any book. */
  detachmentOptions(detachment: string): readonly string[]
  /**
   * The option ID a book's lists store for a VS Data Detachment: its own ID, else the one scoped to
   * the book (`profile-detachment-option-<book>-…`, as BSData copies a Detachment into each
   * chapter); undefined where neither names one alone.
   */
  detachmentOption(catalogueId: string, detachment: string): string | undefined
  /** One option ID can stand for a different record under each Detachment. */
  enhancement(detachment: string, optionId: string): string | undefined
}

/** By VS Data's own IDs; readers move to it from the BSData-keyed indexes. */
export type VsCurrent = {
  release: string
  rulesVersion: string
  definitions: VsDataDefinitions
  /** By VS Data IDs (`vsAttachmentView`); undefined where it has none. */
  attachment(unit: string): VsUnitAttachment | undefined
  saved: VsSavedIds
}

/**
 * Shares the roster data's definitions, read when first asked so the effect facts the loader lays
 * on it afterwards are in them.
 */
export function vsCurrentOf(roster: VsRosterData, rulesVersion: string): VsCurrent {
  let byDetachment: Map<string, string[]> | undefined
  const optionsOf = (detachment: string) => {
    byDetachment ??= Object.entries(roster.detachments).reduce((found, [option, id]) => {
      if (id) found.set(id, [...(found.get(id) ?? []), option])
      return found
    }, new Map<string, string[]>())
    return byDetachment.get(detachment) ?? []
  }
  return {
    release: roster.construction.release,
    rulesVersion,
    get definitions() {
      return vsRosterDefinitions(roster)
    },
    attachment: (unit) => vsAttachmentView(vsRosterDefinitions(roster))(unit),
    saved: {
      unit: (catalogueId, entryId) => inBook(roster.units, catalogueId, entryId),
      faction: (catalogueId) => roster.books[bareBookId(catalogueId)],
      detachment: (id) => roster.detachments[id],
      detachmentOptions: optionsOf,
      detachmentOption: (catalogueId, detachment) => {
        const options = optionsOf(detachment)
        const own = options.filter((option) => !option.startsWith(BOOK_SCOPED))
        if (own.length) return own.length === 1 ? own[0] : undefined
        const scoped = options.filter((option) => option.startsWith(`${BOOK_SCOPED}${bareBookId(catalogueId)}-`))
        return scoped.length === 1 ? scoped[0] : undefined
      },
      enhancement: (detachment, optionId) => roster.enhancements[`${detachment}/${optionId}`],
    },
  }
}
