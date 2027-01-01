import { useInfiniteQuery } from '@tanstack/react-query'
import { uniqueBy } from '../../../core/collections'
import { battlesFrom, battlesQuery } from '../../queries'

const FINISHED = { status: { in: ['finished'], out: [] } }

/** The most finished games a page shows beside those under way. */
export const FINISHED_SHOWN = 3

/** The player's latest battles, always with the last finished ones a page shows. */
export function useMyBattles() {
  const feed = useInfiniteQuery(battlesQuery())
  const battles = battlesFrom(feed.data)
  // Unfinished battles touched since can fill the feed's first page, so the last games played are looked for by themselves.
  const buried = feed.hasNextPage && battles.filter((battle) => battle.status === 'finished').length < FINISHED_SHOWN
  const finished = useInfiniteQuery({ ...battlesQuery(FINISHED), enabled: buried })
  return { battles: buried ? uniqueBy([...battles, ...battlesFrom(finished.data)], (battle) => battle.token) : battles, feed }
}
