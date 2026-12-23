import { completedPendingNativeAuth, type PendingNativeAuth } from './pendingNativeAuth'

/** Where the shell keeps the one pending sign-in, so a restart can still finish it. */
type PendingStore = { set(value: string): Promise<void>; remove(): Promise<void> }

/** The provider attempts whose callback the shell already took, so a callback that arrives twice finishes once. */
export function nativeAuthAttempts(store: PendingStore) {
  const finished = new Set<string>()

  return {
    /** Stores the completed sign-in for its exchange. False when the attempt already finished. */
    async finish(pending: PendingNativeAuth, callbackUrl: string) {
      if (finished.has(pending.challenge)) return false
      finished.add(pending.challenge)
      try {
        await store.set(JSON.stringify(completedPendingNativeAuth(pending, callbackUrl)))
        return true
      } catch (error) {
        finished.delete(pending.challenge)
        throw error
      }
    },

    /** Drops the pending sign-in. */
    async close(_pending: Pick<PendingNativeAuth, 'challenge'>) {
      await store.remove()
      return true
    },
  }
}
