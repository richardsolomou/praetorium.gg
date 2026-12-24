import type { FilterShares } from '../../components/FilterBar'
import { countLabel } from '../../text'

/** The filters that say what tournament lists take: each with its share, in the order every list offers them. */
export const SHARED_FACETS: ReadonlySet<string> = new Set(['faction', 'detachment', 'unit'])
/** Below this many lists one list moves a share by more than five points, so only the counts are shown. */
const SHARE_SAMPLE = 20

/** What each choice's share is of. The lists are published top finishes, so it says what they take and never how well it does. */
export function tournamentShares(lists: number | undefined): FilterShares | undefined {
  if (!lists) return undefined
  const few = lists < SHARE_SAMPLE
  return {
    of: (count) => (few ? null : count / lists),
    note: few
      ? `${countLabel(lists, 'published top finish', 'published top finishes')}, too few for shares`
      : `Share of ${lists} published top finishes`,
  }
}
