import type { RosterPick } from '../../src/core/roster'
import type { LoadedCatalogue } from '../../src/shared/catalogueIndex'

/**
 * The keywords the wargear a catalogue pick carries gives its unit, as a Flare launcher gives Smoke: BSData links them to
 * the wargear's own entry, which the unit's keywords, read from it and its models, leave out.
 */
export function carriedKeywords(_loaded: LoadedCatalogue, _catalogueId: string, _pick: RosterPick): string[] {
  return []
}
