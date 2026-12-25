import { useState } from 'react'
import { Copy } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { useLoadNear } from '../../components/LoadMore'
import { useHydrated } from '../../useClientValue'
import { ACTIVITY_COUNTS_SLOT } from './RosterActivityCounts'
import {
  ROSTER_ROW,
  ROSTER_ROW_ACTIONS,
  ROSTER_ROW_FOOT,
  ROSTER_ROW_LINK,
  ROSTER_ROWS,
  rosterCardStyle,
  RosterSummarySkeleton,
  SkeletonText,
} from './RosterSummary'

/** The page's stacks of lists run to a phone's edges, each card's text on the gutter. */
export const BLED_ROWS = `phone-bleed ${ROSTER_ROWS}`

/** Rows enough to fill a tall screen, so neither placeholders nor a fresh answer leave a gap below them. */
export const SCREEN_ROWS = 10

/** Rows still to come, laid out as a roster row is, so the lists land where their placeholders stood. */
export function DiscoveredRosterSkeleton() {
  return Array.from({ length: SCREEN_ROWS }, (_, index) => (
    <div key={index} className={ROSTER_ROW} style={rosterCardStyle()} aria-hidden>
      <div className={ROSTER_ROW_LINK}>
        <RosterSummarySkeleton />
      </div>
      <div className={ROSTER_ROW_FOOT}>
        <SkeletonText className="chip shrink-0">Tournament list</SkeletonText>
        <SkeletonText>Shared at an event by a player</SkeletonText>
        <SkeletonText>Fielded by a player</SkeletonText>
        <span className={ROSTER_ROW_ACTIONS}>
          <SkeletonText>
            <Button variant="ghost" size="sm" tabIndex={-1}>
              <Copy /> Duplicate
            </Button>
          </SkeletonText>
          <span className={`inline-flex text-xs ${ACTIVITY_COUNTS_SLOT}`}>
            <SkeletonText>
              <span className="w-19">0</span>
            </SkeletonText>
          </span>
        </span>
      </div>
    </div>
  ))
}

/** The lists still to load, as rows the feed asks for once they come within reach of the screen. */
export function MoreLists({ loading, onLoad, first }: { loading: boolean; onLoad: () => void; first: boolean }) {
  const [rows, setRows] = useState<HTMLDivElement | null>(null)
  useLoadNear(rows, loading, onLoad)
  // A stale list reads as loading from the browser's first frame but never on the server's. Text that differs between the
  // two makes React draw every list again, which drops a press made meanwhile.
  const busy = useHydrated() && loading
  return (
    // Below loaded rows they are rows of the same stack, pulled up past the section's gap to meet the last card's rule.
    // Mostly far down the page, they are styled and laid out only near the screen: on a phone they cost a filter more than its lists.
    <div
      ref={setRows}
      aria-busy={busy}
      className={cn(BLED_ROWS, !first && '-mt-[calc(0.75rem+1px)] [content-visibility:auto] [contain-intrinsic-block-size:auto_85rem]')}
    >
      <output className="sr-only">{busy ? 'Loading more lists…' : 'More lists to load'}</output>
      <DiscoveredRosterSkeleton />
    </div>
  )
}
