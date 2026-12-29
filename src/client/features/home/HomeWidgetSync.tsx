import { useInfiniteQuery, useQuery } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import { setNativeHomeWidget, useNativeHomeWidget } from '../../nativeBridge'
import { battlesFrom, battlesQuery, meQuery } from '../../queries'
import { ABANDONED_AFTER, underWay } from '../battles/battle'
import { useOutstanding } from '../notifications/outstanding'
import { homeWidget } from './homeWidget'

/** Keeps the phone's home screen widget to the games under way and what is due, from whichever page is open. */
export function HomeWidgetSync() {
  const { data: me } = useQuery(meQuery())
  const wanted = useNativeHomeWidget()
  const reads = wanted && Boolean(me)
  const { data: feed } = useInfiniteQuery({ ...battlesQuery(), enabled: reads })
  const { rostersDue, leagueGames, gamesRead } = useOutstanding(reads)
  const [now] = useState(() => Date.now())
  // It waits for every list it draws from, so it never shows a partial picture as everything there is.
  const widget =
    !wanted || me === undefined
      ? undefined
      : me === null
        ? null
        : feed && gamesRead
          ? JSON.stringify(
              homeWidget(
                me.id,
                { games: battlesFrom(feed).filter((battle) => underWay(battle, now - ABANDONED_AFTER)), leagueGames, rostersDue },
                now,
              ),
            )
          : undefined
  useEffect(() => {
    if (widget !== undefined) setNativeHomeWidget(widget === null ? null : JSON.parse(widget))
  }, [widget])
  return null
}
