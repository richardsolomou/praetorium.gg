import { Copy, Eye } from 'lucide-react'
import { createContext, type ReactNode, useContext, useMemo } from 'react'
import { useQuery } from '@tanstack/react-query'
import type { RosterActivity, RosterEngagement } from '../../../core/rosterTrending'
import { discoverActivityCounts } from '../../functions'
import { countLabel } from '../../text'
import { useHydrated } from '../../useClientValue'
import { liveProductRefresh } from '../../liveProductRefresh'

const LiveCounts = createContext<ReadonlyMap<string, RosterEngagement | null> | null>(null)

export function LiveRosterActivity({ keys, children }: { keys: string[]; children: ReactNode }) {
  const hydrated = useHydrated()
  const { data } = useQuery({
    queryKey: ['discover-activity', keys],
    queryFn: ({ signal }) => discoverActivityCounts({ data: keys, signal }),
    enabled: hydrated && keys.length > 0,
    refetchInterval: () => (liveProductRefresh() ? false : 20_000),
  })
  const counts = useMemo(() => (data ? new Map(keys.map((key, index) => [key, data[index] ?? null])) : null), [data, keys])
  return <LiveCounts.Provider value={counts}>{children}</LiveCounts.Provider>
}

/**
 * Where the counts sit among a card's actions: last and as wide whatever they say, so the buttons before them line up from
 * card to card; on a phone, at the start of the line with the buttons at its edge, as there is no room for all three.
 */
export const ACTIVITY_COUNTS_SLOT = 'max-sm:order-first max-sm:mr-auto sm:min-w-24 sm:justify-end'

export function RosterActivityCounts({ activity }: { activity?: RosterActivity }) {
  const live = useContext(LiveCounts)
  const counts = activity && (live?.has(activity.key) ? live.get(activity.key) : activity.counts)
  const { keeps = 0, opens = 0 } = counts ?? {}
  const reused = countLabel(keeps, 'copy', 'copies')
  const opened = countLabel(opens, 'open')
  return (
    <span className={`inline-flex shrink-0 items-center gap-3 text-dim tabular-nums ${ACTIVITY_COUNTS_SLOT}`}>
      <span className="inline-flex items-center gap-1.5" title={reused}>
        <Copy className="size-3.5" aria-hidden />
        <span aria-hidden>{keeps}</span>
        <span className="sr-only">{reused}</span>
      </span>
      <span className="inline-flex items-center gap-1.5" title={opened}>
        <Eye className="size-3.5" aria-hidden />
        <span aria-hidden>{opens}</span>
        <span className="sr-only">{opened}</span>
      </span>
    </span>
  )
}
