import { completedPendingNativeAuth, type PendingNativeAuth } from './pendingNativeAuth'

type PendingStore = { set(value: string): Promise<void>; remove(): Promise<void> }

/**
 * The browser session's result and the link listener race: whichever decides first wins, and each decides before it
 * waits on storage, while a failed removal goes to `report` because the attempt is closed either way.
 */
export function nativeAuthAttempts(store: PendingStore, report: (error: unknown) => void) {
  const decided = new Map<string, 'finished' | 'closed'>()
  const removePending = () => store.remove().catch(report)

  return {
    /** False when the attempt was already decided. */
    async finish(pending: PendingNativeAuth, callbackUrl: string) {
      if (decided.has(pending.challenge)) return false
      decided.set(pending.challenge, 'finished')
      try {
        await store.set(JSON.stringify(completedPendingNativeAuth(pending, callbackUrl)))
        return true
      } catch (error) {
        if (decided.get(pending.challenge) === 'closed') {
          // The attempt closed during the write, so the stored callback must not survive it.
          await removePending()
          return false
        }
        decided.delete(pending.challenge)
        throw error
      }
    },

    /** False when a callback already finished the attempt, whose stored sign-in stays. */
    async close({ challenge }: Pick<PendingNativeAuth, 'challenge'>) {
      const finished = decided.has(challenge)
      decided.set(challenge, 'closed')
      if (finished) return false
      await removePending()
      return true
    },
  }
}
