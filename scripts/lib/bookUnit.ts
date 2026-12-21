import type { RosterPick } from '../../src/core/roster'
import { unitsIn } from '../../src/shared/cataloguePicker'
import type { LoadedCatalogue } from '../../src/shared/catalogueIndex'
import { vsFirstPickOf } from '../../src/shared/vsDataPicks'

/**
 * A book's unit by the name its roster picker lists it under, Legends and Crucible included, as a player finds it: from
 * the catalogue tree where the catalogue holds one, else from VS Data alone (`unitsIn`).
 */
export function bookUnitNamed(loaded: LoadedCatalogue, catalogueId: string, name: string) {
  const unit = unitsIn(loaded, catalogueId, '', { nonMatchedPlay: true }).find((candidate) => candidate.name === name)
  if (!unit) throw new Error(`${catalogueId} lists no unit named ${name}`)
  return unit
}

/**
 * A book's unit as the builder adds it to a list: by its entry ID, with the VS pick it starts as where VS Data fields it
 * (`vsFirstPickOf`), as with no catalogue tree it always does.
 */
export function addedPick(
  loaded: LoadedCatalogue,
  list: { catalogueId: string; detachmentIds: readonly string[] },
  name: string,
): RosterPick {
  const entryId = bookUnitNamed(loaded, list.catalogueId, name).id
  const vs = vsFirstPickOf(loaded, list, entryId)
  return { catalogueId: list.catalogueId, entryId, ...(vs ? { vs } : {}) }
}
