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

/** A filtered feed walks a bounded stretch per page, so it says it searches further. */
export function MoreBattles({ feed, filtered, order }: { feed: Feed; filtered: boolean; order?: BattleOrder }) {
  if (!feed.hasNextPage) return null
  return (
    <Button variant="outline" size="sm" className="mt-3" disabled={feed.isFetchingNextPage} onClick={() => void feed.fetchNextPage()}>
      {feed.isFetchingNextPage ? 'Loading…' : filtered ? (order ? 'Search newer battles' : 'Search older battles') : 'Show more battles'}
    </Button>
  )
}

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
          <div key={index} className="flex flex-col items-center gap-2 border-y border-edge bleed-px-3 pt-3 pb-2.5" aria-hidden>
            <div className="flex w-full items-center justify-between gap-3">
              <Skeleton className="h-16 w-1/4" />
              <Skeleton className="h-10 w-24" />
              <Skeleton className="h-16 w-1/4" />
            </div>
            <Skeleton className="h-3 w-1/2" />
          </div>
        ))}
      </div>
    </div>
  )
}
