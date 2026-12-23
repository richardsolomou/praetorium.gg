import { completedPendingNativeAuth, type PendingNativeAuth } from './pendingNativeAuth'

/** Where the shell keeps the one pending sign-in, so a restart can still finish it. */
type PendingStore = { set(value: string): Promise<void>; remove(): Promise<void> }

/**
 * One final decision per provider attempt, shared by the browser session's result and the link listener: whichever
 * decides first, finishing on the callback or closing without one, wins, and the other leaves the attempt alone. Each
 * decides before it waits on storage, so nothing can change the outcome in between. An attempt is its PKCE challenge,
 * which every start makes anew.
 *
 * Failing to remove the pending sign-in goes to `report` rather than the caller: the attempt is closed either way, and
 * the caller must still tell the player how it ended.
 */
export function nativeAuthAttempts(store: PendingStore, report: (error: unknown) => void) {
  const decided = new Map<string, 'finished' | 'closed'>()
  const removePending = () => store.remove().catch(report)

  return {
    /** Stores the completed sign-in for its exchange. False when the attempt was already decided. */
    async finish(pending: PendingNativeAuth, callbackUrl: string) {
      if (decided.has(pending.challenge)) return false
      decided.set(pending.challenge, 'finished')
      try {
        await store.set(JSON.stringify(completedPendingNativeAuth(pending, callbackUrl)))
        return true
      } catch (error) {
        if (decided.get(pending.challenge) === 'closed') {
          // Closed during the write, when the callback looked like the winner: now nothing did finish, so it stays closed.
          await removePending()
          return false
        }
        decided.delete(pending.challenge)
        throw error
      }
    },

    /** Drops the pending sign-in. False when a callback already finished the attempt, whose stored sign-in stays. */
    async close({ challenge }: Pick<PendingNativeAuth, 'challenge'>) {
      const finished = decided.has(challenge)
      decided.set(challenge, 'closed')
      if (finished) return false
      await removePending()
      return true
    },
  }
}
