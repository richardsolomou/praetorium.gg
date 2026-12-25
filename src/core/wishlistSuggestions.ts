import { countBy, groupBy } from './collections'
import { compareText } from './text'

type Roster = { entryIds: readonly string[] }

/** Fielded by `rosters` of the `of` rosters read for the army `catalogueId` names. */
export type WishlistSuggestion = { entryId: string; catalogueId: string; rosters: number; of: number }

/** A roster counts once however often it fields a datasheet. */
const rosterCounts = (rosters: readonly Roster[], keep: (entryId: string) => boolean) =>
  countBy(
    rosters.flatMap((roster) => [...new Set(roster.entryIds)].filter(keep)),
    (entryId) => entryId,
  )

/** The player has chosen to build these, so the page suggests them ahead of what other players field. */
export function ownRosterSuggestions(own: readonly (Roster & { catalogueId: string })[]): WishlistSuggestion[] {
  return [...groupBy(own, (roster) => roster.catalogueId)]
    .flatMap(([catalogueId, rosters]) =>
      [...rosterCounts(rosters, () => true)].map(([entryId, count]) => ({ entryId, catalogueId, rosters: count, of: rosters.length })),
    )
    .toSorted((a, b) => b.rosters - a.rosters || b.rosters / b.of - a.rosters / a.of || compareText(a.entryId, b.entryId))
}

/**
 * Ranked by the share of its army's other-player rosters that field it, and named for that army, as a datasheet many armies
 * share belongs to none in particular.
 */
export function wishlistSuggestions(
  own: readonly Roster[],
  armies: readonly { catalogueId: string; rosters: readonly Roster[] }[],
): WishlistSuggestion[] {
  const used = new Set(own.flatMap((roster) => roster.entryIds))
  return armies
    .flatMap(({ catalogueId, rosters }) =>
      [...rosterCounts(rosters, (entryId) => !used.has(entryId))].map(([entryId, count]) => ({
        entryId,
        catalogueId,
        rosters: count,
        of: rosters.length,
      })),
    )
    .toSorted((a, b) => b.rosters / b.of - a.rosters / a.of || b.rosters - a.rosters || compareText(a.entryId, b.entryId))
}
