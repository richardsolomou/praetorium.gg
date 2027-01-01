import { useMinuteClock } from '../../minuteClock'
import { useMyBattles } from '../battles/useMyBattles'
import { homeBattles } from './homeBattles'

/** `now` comes from the loader, so the server and the browser lead with the same game. */
export function useHomeBattles(now: number) {
  const { battles, feed } = useMyBattles()
  // The clock starts once the page has hydrated, and moves a game nobody touches down while Home stays open.
  const clock = useMinuteClock() ?? now
  return { battles, read: Boolean(feed.data), ...homeBattles(battles, clock) }
}
