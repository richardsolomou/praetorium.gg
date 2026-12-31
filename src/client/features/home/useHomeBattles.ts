import { useInfiniteQuery } from '@tanstack/react-query'
import { battlesFrom, battlesQuery } from '../../queries'
import { useMinuteClock } from '../../minuteClock'
import { homeBattles } from './homeBattles'

const FINISHED = { status: { in: ['finished'], out: [] } }

/** `now` comes from the loader, so the server and the browser lead with the same game. */
export function useHomeBattles(now: number) {
  const feed = useInfiniteQuery(battlesQuery())
  const battles = battlesFrom(feed.data)
  // Unfinished battles touched since can fill the feed's first page, so the last game played is looked for by itself.
  const buried = feed.hasNextPage && !battles.some((battle) => battle.status === 'finished')
  const finished = useInfiniteQuery({ ...battlesQuery(FINISHED), enabled: buried })
  // The clock starts once the page has hydrated, and moves a game nobody touches down while Home stays open.
  const clock = useMinuteClock() ?? now
  return { battles, read: Boolean(feed.data), ...homeBattles(buried ? [...battles, ...battlesFrom(finished.data)] : battles, clock) }
}
