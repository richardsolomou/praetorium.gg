import type { Facet } from '../../../core/listFilter'
import type { FilterShares } from '../../components/FilterBar'
import { countLabel } from '../../text'

/** The filters that say what tournament lists take: each with its share, in the order every list offers them. */
const SHARED_FACETS: ReadonlySet<string> = new Set(['faction', 'detachment', 'unit'])
/**
 * Whether a filter's shares say anything: a Detachment or a unit belongs to its faction, so with none chosen its share of
 * every army's lists would only measure how many play the faction.
 */
export const showsShares = (key: string, faction: Facet | undefined) =>
  SHARED_FACETS.has(key) && (key === 'faction' || Boolean(faction?.in.length))
/** Below this many lists one list moves a share by more than five points, so only the counts are shown. */
const SHARE_SAMPLE = 20

/** What each choice's share is of. The lists are published top finishes, so it says what they take and never how well it does. */
export function tournamentShares(lists: number | undefined): FilterShares | undefined {
  if (!lists) return undefined
  const few = lists < SHARE_SAMPLE
  return {
    lists,
    of: (count) => (few ? null : count / lists),
    note: few
      ? `${countLabel(lists, 'published top finish', 'published top finishes')}, too few for shares`
      : `Share of ${lists} published top finishes`,
  }
}

/** With no faction chosen, each Detachment's share is of the lists of the factions that offer it, `lists` by its value. */
export const sharesByFaction = (lists: Readonly<Record<string, number>>): FilterShares => ({
  of: (count, value) => (Object.hasOwn(lists, value) && lists[value]! >= SHARE_SAMPLE ? count / lists[value]! : null),
  note: 'Share of its own faction’s published top finishes',
})
