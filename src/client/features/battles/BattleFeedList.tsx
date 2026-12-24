import type { ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import type { BattleOrder } from '../../../core/battleFilter'
import { updatingClass } from '../../components/FilterBar'
import { NoFilterMatches } from '../../components/NoFilterMatches'
import type { Battle } from './battle'
import { BattleShelf } from './BattleShelf'

type Feed = {
  hasNextPage: boolean
  isFetchingNextPage: boolean
  isPending: boolean
  isPlaceholderData: boolean
  fetchNextPage: () => unknown
}

/** The next page of a battle feed; a filtered feed walks a bounded stretch per page, so it says it searches further. */
export function MoreBattles({ feed, filtered, order }: { feed: Feed; filtered: boolean; order?: BattleOrder }) {
  if (!feed.hasNextPage) return null
  return (
    <Button variant="outline" size="sm" className="mt-3" disabled={feed.isFetchingNextPage} onClick={() => void feed.fetchNextPage()}>
      {feed.isFetchingNextPage ? 'Loading…' : filtered ? (order ? 'Search newer battles' : 'Search older battles') : 'Show more battles'}
    </Button>
  )
}

/** One filtered battle feed as a single shelf, for a page whose battles are one section of it rather than the whole page. */
export function BattleFeedList({
  name,
  battles,
  feed,
  filtered,
  order,
  viewerId,
  label,
  empty,
}: {
  name: string
  battles: readonly Battle[]
  feed: Feed
  filtered: boolean
  order?: BattleOrder
  viewerId?: string
  label?: (battle: Battle) => string
  /** What an unfiltered feed with no battles says. */
  empty: ReactNode
}) {
  const more = <MoreBattles feed={feed} filtered={filtered} order={order} />
  if (feed.isPending) return <BattlesSkeleton />
  if (!battles.length)
    return filtered ? (
      <div>
        <NoFilterMatches>
          {feed.hasNextPage ? 'None of the battles searched so far match.' : 'No battles match these filters.'}
        </NoFilterMatches>
        {more}
      </div>
    ) : (
      empty
    )
  return (
    <div className={updatingClass(feed.isPlaceholderData)}>
      {/* A page's feed sits in its column, so the cards run to a phone's edges. */}
      <div className="phone-bleed">
        <BattleShelf name={name} battles={battles} viewerId={viewerId} label={label} />
      </div>
      {more}
    </div>
  )
}

function BattlesSkeleton() {
  return (
    <div aria-label="Loading battles">
      <Skeleton className="mb-3 h-5 w-24" />
      <div className="phone-bleed card-stack">
        {Array.from({ length: 2 }, (_, index) => (
          <div key={index} className="space-y-2 border-y border-edge bleed-px-3 pt-2.5 pb-2" aria-hidden>
            <div className="flex items-center justify-between gap-3">
              <Skeleton className="h-10 w-1/3" />
              <Skeleton className="h-7 w-20" />
              <Skeleton className="h-10 w-1/3" />
            </div>
            <Skeleton className="h-3 w-1/2" />
          </div>
        ))}
      </div>
    </div>
  )
}
