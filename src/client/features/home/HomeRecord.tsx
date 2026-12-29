import { Link } from '@tanstack/react-router'
import { Skeleton } from '@/components/ui/skeleton'
import { cn } from '@/lib/utils'
import type { ServiceRecord } from '../../../core/serviceRecord'
import { countLabel } from '../../text'

export type HomeRecordData = {
  record: Pick<ServiceRecord, 'battles' | 'won' | 'lost' | 'drawn'>
  rank: { place: number; of: number } | null
}

/** What the player's latest rated games did to their rating; null until a game has moved it. */
export type RatingTrend = { change: number; games: number } | null

/** A skeleton of the same height holds the line while the record is folded, so the page does not jump when it arrives. */
export function HomeRecord({ userId, data, rating }: { userId: string; data: HomeRecordData | undefined; rating: RatingTrend }) {
  if (!data) return <Skeleton className="h-6 w-64 max-w-full" aria-label="Loading your record" />
  const { record, rank } = data
  if (!record.battles) return <p className="text-sm leading-6 text-dim">Your record starts with your first finished battle.</p>
  return (
    <Link
      to="/users/$userId"
      params={{ userId }}
      data-home-record
      className="group flex w-fit flex-wrap gap-x-5 text-sm leading-6 text-dim"
    >
      <span>
        <b className="figure text-bone group-hover:text-parchment">
          {record.won}–{record.drawn}–{record.lost}
        </b>{' '}
        record
      </span>
      {rating ? (
        <span>
          <b className={cn('figure', rating.change > 0 ? 'text-achieved' : rating.change < 0 ? 'text-rust' : 'text-bone')}>
            {rating.change > 0 ? '+' : rating.change < 0 ? '−' : ''}
            {Math.abs(rating.change)}
          </b>{' '}
          rating in {countLabel(rating.games, 'game')}
        </span>
      ) : null}
      <span>
        {rank ? (
          <>
            <b className="figure text-bone">#{rank.place}</b> of {rank.of}
          </>
        ) : (
          'Unranked'
        )}
      </span>
    </Link>
  )
}
