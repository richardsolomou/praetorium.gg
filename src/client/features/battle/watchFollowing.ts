import { setNativeWatchBattle } from '../../nativeBridge'

/**
 * Outlives its page, since the watch polls it, until another battle replaces it or the account signs out;
 * a finished battle only replaces itself.
 */
let following: string | null = null

export const followedBattle = () => following
export function followBattle(token: string) {
  following = token
}

export function clearWatchBattle() {
  following = null
  setNativeWatchBattle(null)
}
