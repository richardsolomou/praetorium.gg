import type { LoadedCatalogue } from './catalogueIndex'
import { storedNames } from './importNames'
import { RETIRED_DATASHEET_NAME } from './pricing'
import type { LoadedRules } from './rules'
import { type FrozenDatasheetNames, vsFrozenDatasheetName, vsUnitName } from './vsDataNames'

const NO_NAMES: FrozenDatasheetNames = new Map()

/**
 * The name a variant's comparison gives a datasheet its list holds, read from VS Data and the frozen names alone, never the
 * catalogue's BSData tree: VS Data's where it names that datasheet alone, else as BSData last named it, else VS Data's
 * shared name. A datasheet none of them name any more, or one on rules no longer held, reads as retired, never as its ID.
 */
export function variantUnitName(
  loaded: LoadedCatalogue | null | undefined,
  rules: Pick<LoadedRules, 'importNames'> | null | undefined,
  catalogueId: string,
  entryId: string,
) {
  if (!loaded) return RETIRED_DATASHEET_NAME
  const frozen = rules?.importNames?.datasheetNames ?? NO_NAMES
  return (
    vsFrozenDatasheetName(loaded, catalogueId, entryId, frozen) ??
    storedNames(frozen, loaded, entryId)?.at(-1) ??
    vsUnitName(loaded, catalogueId, entryId) ??
    RETIRED_DATASHEET_NAME
  )
}
