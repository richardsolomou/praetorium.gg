import { definitionAndTarget, isAbilityProfile } from '../../src/core/catalogue'
import { weaponPhase } from '../../src/core/datasheetStructure'
import { keywordNames, type Selection } from '../../src/core/evaluate'
import type { RosterPick } from '../../src/core/roster'
import type { LoadedCatalogue } from '../../src/shared/catalogueIndex'
import { buildRosterPick } from '../../src/shared/rosterDatasheetContext'

/**
 * The keywords the wargear a catalogue pick carries gives its unit, as a Flare launcher gives Smoke: BSData links them to
 * the wargear's own entry, which the unit's keywords, read from it and its models, leave out. Only wargear printing an
 * ability and no weapon counts; a weapon's categories (Plasma) and a roster role's (Warlord) are BSData's bookkeeping.
 */
export function carriedKeywords(loaded: LoadedCatalogue, catalogueId: string, pick: RosterPick) {
  const ids = new Set<string>()
  const visit = (selection: Selection) => {
    for (const child of selection.selections ?? []) {
      const definition = loaded.index.definitions.get(child.id)
      const own = definition ? definitionAndTarget(definition, loaded.index) : []
      const profiles = own.flatMap((entry) => entry.profiles ?? [])
      // Static `categoryLinks` only: a modifier that removes or hides one of these categories is not applied.
      if (child.count !== 0 && profiles.some(isAbilityProfile) && !profiles.some((profile) => weaponPhase(profile.typeName ?? '')))
        for (const entry of own) for (const link of entry.categoryLinks ?? []) ids.add(link.targetId)
      visit(child)
    }
  }
  const built = buildRosterPick(loaded, catalogueId, [], pick)?.selection
  if (built) visit(built)
  return keywordNames([...ids], loaded.index)
}
