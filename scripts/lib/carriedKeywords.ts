import { definitionAndTarget, resolve } from '../../src/core/catalogue'
import { keywordNames, type Selection } from '../../src/core/evaluate'
import type { RosterPick } from '../../src/core/roster'
import type { LoadedCatalogue } from '../../src/shared/catalogueIndex'
import { buildRosterPick } from '../../src/shared/rosterDatasheetContext'

/**
 * The keywords the wargear a catalogue pick carries gives its unit, as a Flare launcher gives Smoke: BSData links them to
 * the wargear's own entry, which the unit's keywords, read from it and its models, leave out.
 */
export function carriedKeywords(loaded: LoadedCatalogue, catalogueId: string, pick: RosterPick) {
  const ids = new Set<string>()
  const visit = (selection: Selection) => {
    for (const child of selection.selections ?? []) {
      const definition = loaded.index.definitions.get(child.id)
      if (definition && child.count !== 0 && (resolve(definition, loaded.index) as { type?: string }).type === 'upgrade')
        for (const own of definitionAndTarget(definition, loaded.index)) for (const link of own.categoryLinks ?? []) ids.add(link.targetId)
      visit(child)
    }
  }
  const built = buildRosterPick(loaded, catalogueId, [], pick)?.selection
  if (built) visit(built)
  return keywordNames([...ids], loaded.index)
}
