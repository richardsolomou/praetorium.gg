import type { Roster } from '../core/battle'
import { ROSTER_NAME_MAX_LENGTH } from '../core/battleFormat'
import { catalogueEditionId } from '../core/catalogueEdition'
import type { LoadedCatalogue } from '../shared/catalogueIndex'
import type { CatalogueTranslations } from '../shared/catalogueTranslations'
import { factionDisplayName, vsFactionOf } from '../shared/factionNames'
import { matchesImportFaction } from '../shared/rosterFiles'

type ArmyCatalogue = Pick<LoadedCatalogue, 'factions' | 'index' | 'vsPoints'>

/**
 * One side's army as BCP names it: its faction alone, since BCP keeps no list or detachment.
 * A faction the catalogue holds fields as that army at the event's size; any other is named as
 * BCP spells it, with no size made up for it.
 */
export function bcpArmyRoster(
  factionName: string | null | undefined,
  limit: number | null,
  loaded: ArmyCatalogue,
  translations?: CatalogueTranslations,
): Roster {
  const stated = factionName?.trim() ?? ''
  const book = stated
    ? loaded.factions
        .filter((candidate) =>
          matchesImportFaction(stated, { bookNames: [candidate.name], vsFaction: vsFactionOf(loaded, candidate.id) }, translations),
        )
        // BCP names no rules version, so the base catalogue reads it.
        .sort((left, right) => Number(catalogueEditionId(left.id) !== null) - Number(catalogueEditionId(right.id) !== null))[0]
    : undefined
  if (!book || limit === null) {
    const name = (book ? factionDisplayName(book.name) : stated.slice(0, ROSTER_NAME_MAX_LENGTH)) || 'Unknown army'
    return { name, text: name }
  }
  const name = factionDisplayName(book.name)
  return {
    name,
    text: name,
    built: {
      catalogueId: book.id,
      revision: loaded.index.revision,
      limit,
      detachment: null,
      detachments: [],
      disposition: null,
      units: [],
    },
  }
}
