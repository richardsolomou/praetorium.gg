import { useQuery } from '@tanstack/react-query'
import { meQuery, onboardingQuery } from '../../queries'
import { useHydrated } from '../../useClientValue'

export const TRACKER_PITCH = 'Praetorium adds your CP, checks stratagems and keeps a replay.'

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
