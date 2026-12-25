import type { CatalogueEdition } from '../core/catalogueEdition'
import type { VsCurrent } from './vsCurrent'
import type { VsRosterData } from './vsDataLegality'
import type { VsPointsIndex } from './vsDataPoints'
import type { VsProfilesIndex } from './vsDataProfiles'

/**
 * What a loaded rules version holds from VS Data alone; code typed by it can't read the catalogue.
 */
export type VsLoaded = {
  edition?: CatalogueEdition
  /** By the BSData IDs saved lists hold; the field manual prices what they leave out. */
  vsPoints?: VsPointsIndex
  /** Without wargear, for checking the lists the catalogue builds. */
  vsRoster?: VsRosterData
  /** A pick saved in another rules version is read in it where this one's lack it. */
  vsRosterIn?: (rulesVersion: string) => VsRosterData | null
  /** Which datasheets print (`vsOnlyLines`). */
  vsProfiles?: VsProfilesIndex
  /** The weapon and core abilities, by name, whose rule is VS Data's. */
  keywords?: readonly string[]
  /** By BSData entry ID (`baseSizeOf`). */
  baseSizes?: Readonly<Record<string, string>>
  /**
   * By VS Data's own IDs, with the saved IDs it reads lists by; every composed or downloaded rules
   * version has it (`materializeSummaries`, `OutdatedDownload`), and a catalogue without it offers
   * no datasheet.
   */
  vs?: VsCurrent
}
