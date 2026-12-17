import { countBy, groupBy } from './collections'
import { compareText } from './text'

type Roster = { entryIds: readonly string[] }

/** A datasheet to suggest, for the army `catalogueId` names, fielded by `rosters` of `of` rosters; `yours` when they are the player's own. */
export type WishlistSuggestion = { entryId: string; catalogueId: string; rosters: number; of: number; yours?: true }

/** How many of the rosters field each datasheet, counting a roster once however often it fields it. */
const rosterCounts = (rosters: readonly Roster[], keep: (entryId: string) => boolean) =>
  countBy(
    rosters.flatMap((roster) => [...new Set(roster.entryIds)].filter(keep)),
    (entryId) => entryId,
  )

/**
 * Datasheets for the player's wishlist: first those the player's own active rosters field, marked `yours`, then those other
 * players field in the player's armies that none of the player's own rosters use.
 *
 * The player's own come first because they are lists the player has chosen to build; each leads by how many of the player's
 * rosters of its army field it. Each army's other-player rosters are counted apart, so a suggestion leads by the share of its
 * army's rosters that field it, and names the army it was suggested for: a datasheet many armies share, such as a fortification,
 * belongs to none of them in particular. A datasheet nobody fields is never suggested.
 */
export function wishlistSuggestions(
  own: readonly (Roster & { catalogueId: string; active: boolean })[],
  armies: readonly { catalogueId: string; rosters: readonly Roster[] }[],
): WishlistSuggestion[] {
  const yours = [
    ...groupBy(
      own.filter((roster) => roster.active),
      (roster) => roster.catalogueId,
    ),
  ]
    .flatMap(([catalogueId, rosters]) =>
      [...rosterCounts(rosters, () => true)].map(([entryId, count]) => ({
        entryId,
        catalogueId,
        rosters: count,
        of: rosters.length,
        yours: true as const,
      })),
    )
    .toSorted((a, b) => b.rosters - a.rosters || b.rosters / b.of - a.rosters / a.of || compareText(a.entryId, b.entryId))
  const used = new Set(own.flatMap((roster) => roster.entryIds))
  const theirs = armies
    .flatMap(({ catalogueId, rosters }) =>
      [...rosterCounts(rosters, (entryId) => !used.has(entryId))].map(([entryId, count]) => ({
        entryId,
        catalogueId,
        rosters: count,
        of: rosters.length,
      })),
    )
    .toSorted((a, b) => b.rosters / b.of - a.rosters / a.of || b.rosters - a.rosters || compareText(a.entryId, b.entryId))
  return [...yours, ...theirs]
}
