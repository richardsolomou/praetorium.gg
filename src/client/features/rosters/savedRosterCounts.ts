import { countFacets } from '../../../core/facetCounts'
import type { Facet } from '../../../core/listFilter'
import { rosterAssessmentValues } from '../../../core/rosterDiscovery'

/** The filters a saved list is counted under: the chooser's, of which a profile's are a part. */
export const SAVED_ROSTER_FACETS = ['faction', 'detachment', 'size', 'legality', 'points'] as const
type SavedRosterFacet = (typeof SAVED_ROSTER_FACETS)[number]

/** A saved list as the roster choosers and a player's profile filter it. */
export type SavedRosterCountRow = {
  /** Its faction's slug, `null` for a faction the index does not hold, `undefined` while the index loads. */
  faction: string | null | undefined
  detachmentIds: readonly string[]
  /** As `listSizeKey` files it. */
  size: string
  /** Its price, `undefined` until it is priced: a list nothing has priced yet is unknown, not unpriceable. */
  assessment: { points?: number | null; problem?: string | null } | undefined
}

function valuesOf(row: SavedRosterCountRow, key: SavedRosterFacet): readonly string[] | undefined {
  if (key === 'faction') return row.faction === undefined ? undefined : row.faction === null ? [] : [row.faction]
  if (key === 'detachment') return row.detachmentIds
  if (key === 'size') return [row.size]
  const { assessment } = row
  return assessment && rosterAssessmentValues({ points: assessment.points ?? null, problem: assessment.problem ?? null })[key]
}

/**
 * How many lists each choice would show beside the other filters. A filter whose count could include a list not yet
 * priced shows none while a legality or points filter is on, rather than a nought that may be wrong.
 */
export function savedRosterCounts(rows: readonly SavedRosterCountRow[], facets: Partial<Record<SavedRosterFacet, Facet>>) {
  return countFacets(rows, { keys: SAVED_ROSTER_FACETS, chosen: facets, valuesOf })
}
