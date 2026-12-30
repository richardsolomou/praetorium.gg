import { useInfiniteQuery, useQuery } from '@tanstack/react-query'
import { battlesFrom, battlesQuery, meQuery } from '../../queries'
import { useHydrated } from '../../useClientValue'
import { beingPlayed } from './battle'
import { useMinuteClock } from '../../minuteClock'

/** Whether the player has a game being played now, for the navigation to say so on every page. `NavigationReads` asks for it. */
export function useLiveGame() {
  const hydrated = useHydrated()
  const { data: me } = useQuery(meQuery())
  const { data } = useInfiniteQuery({ ...battlesQuery(), enabled: false })
  const now = useMinuteClock()
  return hydrated && Boolean(me) && now !== null && battlesFrom(data).some((battle) => beingPlayed(battle, now))
}
