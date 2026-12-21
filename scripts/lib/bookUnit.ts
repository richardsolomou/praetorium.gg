import { unitsIn } from '../../src/shared/cataloguePicker'
import type { LoadedCatalogue } from '../../src/shared/catalogueIndex'

/**
 * A book's unit by the name its roster picker lists it under, Legends and Crucible included, as a player finds it: from
 * the catalogue tree where the catalogue holds one, else from VS Data alone (`unitsIn`).
 */
export function bookUnitNamed(loaded: LoadedCatalogue, catalogueId: string, name: string) {
  const unit = unitsIn(loaded, catalogueId, '', { nonMatchedPlay: true }).find((candidate) => candidate.name === name)
  if (!unit) throw new Error(`${catalogueId} lists no unit named ${name}`)
  return unit
}
