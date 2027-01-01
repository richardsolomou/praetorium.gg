import { useInfiniteQuery } from '@tanstack/react-query'
import { battlesFrom, battlesQuery } from '../../queries'

const FINISHED = { status: { in: ['finished'], out: [] } }

/** The player's latest battles, always with some finished ones where they have any. */
export function useMyBattles() {
  const feed = useInfiniteQuery(battlesQuery())
  const battles = battlesFrom(feed.data)
  // Unfinished battles touched since can fill the feed's first page, so the last games played are looked for by themselves.
  const buried = feed.hasNextPage && !battles.some((battle) => battle.status === 'finished')
  const finished = useInfiniteQuery({ ...battlesQuery(FINISHED), enabled: buried })
  return { battles: buried ? [...battles, ...battlesFrom(finished.data)] : battles, feed }
}
