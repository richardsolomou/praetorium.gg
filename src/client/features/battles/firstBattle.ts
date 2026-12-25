import { useQuery } from '@tanstack/react-query'
import { meQuery, onboardingQuery } from '../../queries'
import { useHydrated } from '../../useClientValue'

export const TRACKER_PITCH =
  'Praetorium adds your CP each Command phase, greys out the stratagems you can’t use and says why, reminds you of abilities in the phase they apply to, and asks what each card scored. A game against a friend goes on your record, with a replay of every turn.'

export const TRACKER_HINT = 'Adds your CP, checks stratagems, asks what each card scored and keeps a replay.'

/**
 * False until progress arrives, so a player with games behind them never sees the hint flash in, and while
 * hydrating, because the restored offline cache can hold progress the server render lacked.
 */
export function useFirstBattle() {
  const hydrated = useHydrated()
  const { data: me } = useQuery(meQuery())
  const { data: progress } = useQuery({ ...onboardingQuery(), enabled: Boolean(me) })
  return Boolean(hydrated && me && progress && !progress.completedTasks.includes('battle'))
}
