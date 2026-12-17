import type { CatalogueEdition } from '../core/catalogueEdition'
import type { VsCurrent } from './vsCurrent'
import type { VsRosterData } from './vsDataLegality'
import type { VsPointsIndex } from './vsDataPoints'
import type { VsProfilesIndex } from './vsDataProfiles'

/** What a loaded rules version holds from VS Data alone; code typed by it can't read the catalogue. */
export type VsLoaded = {
  edition?: CatalogueEdition
  /** The rules version's VS Data prices, by the BSData IDs saved lists hold; the field manual prices what they leave out. */
  vsPoints?: VsPointsIndex
  /** The rules version's VS Data roster definitions, without wargear, which check the lists the catalogue builds. */
  vsRoster?: VsRosterData
  /** Another rules version's roster definitions and points, which a pick saved in it is read in where this one's lack it. */
  vsRosterIn?: (rulesVersion: string) => VsRosterData | null
  /** The rules version's VS Data stat lines, which datasheets print in place of the catalogue's (`vsStatLinesOf`). */
  vsProfiles?: VsProfilesIndex
  /** The rules version's weapon and core abilities by name, from its VS Data release: the keywords whose rule is VS Data's. */
  keywords?: readonly string[]
  /** Each datasheet's base size text from the rules version's VS Data release, by BSData entry id (`baseSizeOf`). */
  baseSizes?: Readonly<Record<string, string>>
  /**
   * The rules version's VS Data by VS Data's own IDs, with the saved IDs it reads lists by. Every rules version the
   * service composes or a download carries has it (`materializeSummaries`, `OutdatedDownload`); a catalogue without it
   * has no VS Data unit, so it offers no datasheet.
   */
  vs?: VsCurrent
}
