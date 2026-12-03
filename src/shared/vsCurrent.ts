import type { VsDataDefinitions } from '../core/vsDataConstruction'
import { type VsRosterData, vsRosterDefinitions } from './vsDataLegality'
import { inBook } from './vsDataPoints'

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
  /** Every option ID the frozen map files a VS Data Detachment under, in any book; scaffold: none. */
  detachmentOptions(detachment: string): readonly string[]
  /** The option ID a book's lists store for a VS Data Detachment; scaffold: none. */
  detachmentOption(catalogueId: string, detachment: string): string | undefined
  /**
   * The Enhancement a saved Enhancement option reads as, taken under the VS Data Detachment `detachment`: the frozen map
   * files each option under its Detachment, and one option ID can stand for a different record in each.
   */
  enhancement(detachment: string, optionId: string): string | undefined
}

/**
 * The current rules version's VS Data by VS Data's own IDs: its roster definitions, datasheet profiles and points
 * snapshots (`definitions`), and the IDs a saved list's BSData IDs read as (`saved`). Readers move to it from the
 * BSData-keyed indexes; nothing reads it yet.
 */
export type VsCurrent = {
  release: string
  rulesVersion: string
  definitions: VsDataDefinitions
  saved: VsSavedIds
}

/**
 * The current rules version's VS Data from its roster data, sharing its definitions (`vsRosterDefinitions`), which are
 * read when first asked, so the effect facts the loader lays on the roster data afterwards are in them.
 */
export function vsCurrentOf(roster: VsRosterData, rulesVersion: string): VsCurrent {
  return {
    release: roster.construction.release,
    rulesVersion,
    get definitions() {
      return vsRosterDefinitions(roster)
    },
    saved: {
      unit: (catalogueId, entryId) => inBook(roster.units, catalogueId, entryId),
      faction: (catalogueId) => roster.books[catalogueId.slice(catalogueId.indexOf('~') + 1)],
      detachment: (id) => roster.detachments[id],
      detachmentOptions: () => [],
      detachmentOption: () => undefined,
      enhancement: (detachment, optionId) => roster.enhancements[`${detachment}/${optionId}`],
    },
  }
}
