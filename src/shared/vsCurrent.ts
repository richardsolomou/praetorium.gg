import type { VsDataDefinitions } from '../core/vsDataConstruction'
import { vsAttachmentView, type VsUnitAttachment } from './vsAttachmentView'
import { type VsRosterData, vsRosterDefinitions } from './vsDataLegality'
import { inBook } from './vsDataPoints'

/** How BSData names the copy of a Detachment it files in one book, before that book's ID. */
const BOOK_SCOPED = 'profile-detachment-option-'

/**
 * The VS Data IDs a saved list's BSData IDs read as in the current rules version, through the frozen maps
 * (`catalogue/legacy-ids`): the one place a reader of `VsCurrent` meets a BSData ID. Each answers undefined for an ID the
 * rules version reads as no VS Data record.
 */
export type VsSavedIds = {
  /** The unit a datasheet `entryId` of the book `catalogueId` reads as, as the book's own unit where it is another there. */
  unit(catalogueId: string, entryId: string): string | undefined
  /** The faction a book reads as. */
  faction(catalogueId: string): string | undefined
  /** The Detachment a list's Detachment option reads as. */
  detachment(id: string): string | undefined
  /** Every option ID the frozen map files a VS Data Detachment under, in any book. */
  detachmentOptions(detachment: string): readonly string[]
  /**
   * The option ID a book's lists store for a VS Data Detachment: its own ID, else the one scoped to the book
   * (`profile-detachment-option-<book>-…`, as BSData copies a Detachment into each chapter); undefined where neither
   * names one alone.
   */
  detachmentOption(catalogueId: string, detachment: string): string | undefined
  /**
   * The Enhancement a saved Enhancement option reads as, taken under the VS Data Detachment `detachment`: the frozen map
   * files each option under its Detachment, and one option ID can stand for a different record in each.
   */
  enhancement(detachment: string, optionId: string): string | undefined
}

/**
 * The current rules version's VS Data by VS Data's own IDs: its roster definitions, datasheet profiles and points
 * snapshots (`definitions`), who each unit may join (`attachment`), and the IDs a saved list's BSData IDs read as
 * (`saved`). Readers move to it from the BSData-keyed indexes.
 */
export type VsCurrent = {
  release: string
  rulesVersion: string
  definitions: VsDataDefinitions
  /** Who a unit may join, from its attachment record by VS Data IDs (`vsAttachmentView`); undefined where it has none. */
  attachment(unit: string): VsUnitAttachment | undefined
  saved: VsSavedIds
}

/**
 * The current rules version's VS Data from its roster data, sharing its definitions (`vsRosterDefinitions`), which are
 * read when first asked, so the effect facts the loader lays on the roster data afterwards are in them.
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
      faction: (catalogueId) => roster.books[catalogueId.slice(catalogueId.indexOf('~') + 1)],
      detachment: (id) => roster.detachments[id],
      detachmentOptions: optionsOf,
      detachmentOption: (catalogueId, detachment) => {
        const options = optionsOf(detachment)
        const own = options.filter((option) => !option.startsWith(BOOK_SCOPED))
        if (own.length) return own.length === 1 ? own[0] : undefined
        const scoped = options.filter((option) => option.startsWith(`${BOOK_SCOPED}${catalogueId.slice(catalogueId.indexOf('~') + 1)}-`))
        return scoped.length === 1 ? scoped[0] : undefined
      },
      enhancement: (detachment, optionId) => roster.enhancements[`${detachment}/${optionId}`],
    },
  }
}
