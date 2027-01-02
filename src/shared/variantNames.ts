import { isPatrolList } from '../core/combatPatrol'
import type { LoadedCatalogue } from './catalogueIndex'
import { storedNames } from './importNames'
import { RETIRED_DATASHEET_NAME } from './retiredDatasheet'
import type { LoadedRules } from './rules'
import { datasheetName, vsFrozenDatasheetName, vsUnitName } from './vsDataNames'

/** For a unit with no data to name it, as on a device that has not built the list's rules. */
export const UNNAMED_UNIT = 'A unit'

/**
 * VS Data's name where it names that datasheet alone, else BSData's last, else VS Data's shared
 * one, never the catalogue's tree; one none of them name reads as retired, never as its ID, and
 * rules carrying no frozen names, as a download from an earlier release, read the catalogue's own.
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
