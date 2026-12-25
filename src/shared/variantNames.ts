import { isPatrolList } from '../core/combatPatrol'
import type { LoadedCatalogue } from './catalogueIndex'
import { storedNames } from './importNames'
import { RETIRED_DATASHEET_NAME } from './pricing'
import type { LoadedRules } from './rules'
import { datasheetName, vsFrozenDatasheetName, vsUnitName } from './vsDataNames'

/** What a variant's comparison calls a unit it has no data to name, as on a device that has not built the list's rules. */
export const UNNAMED_UNIT = 'A unit'

/**
 * The name a variant's comparison gives a datasheet its list holds, read from VS Data and the frozen names, never the
 * catalogue's BSData tree: VS Data's where it names that datasheet alone, else as BSData last named it, else VS Data's
 * shared name. A datasheet none of them name any more reads as retired, never as its ID. Rules carrying no frozen names,
 * as a download from an earlier release, read the catalogue's own names, as frozen names stand for them.
 */
export function variantUnitName(
  loaded: LoadedCatalogue | null | undefined,
  rules: Pick<LoadedRules, 'importNames'> | null | undefined,
  catalogueId: string,
  entryId: string,
) {
  // A Combat Patrol's one entry differs between variants only by its Enhancement.
  if (isPatrolList({ detachmentIds: [entryId] })) return 'Enhancement'
  // Missing data says nothing about whether the unit is still current.
  if (!loaded) return UNNAMED_UNIT
  const frozen = rules?.importNames?.datasheetNames
  if (!frozen?.size)
    return datasheetName(loaded, catalogueId, entryId) ?? vsUnitName(loaded, catalogueId, entryId) ?? RETIRED_DATASHEET_NAME
  return (
    vsFrozenDatasheetName(loaded, catalogueId, entryId, frozen) ??
    storedNames(frozen, loaded, entryId)?.at(-1) ??
    vsUnitName(loaded, catalogueId, entryId) ??
    RETIRED_DATASHEET_NAME
  )
}
