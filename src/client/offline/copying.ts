import type { SavedCopyRead } from '../../server/functions/savedCopies'

type Input = Partial<Record<'id' | 'token' | 'eventToken' | 'userId' | 'before' | 'filter' | 'order', unknown>>

/** What tells one call of a read from another: every input that changes what it asks for. */
const identity = (read: SavedCopyRead, data?: unknown) => {
  const { id, token, eventToken, userId, before, filter, order } = (data ?? {}) as Input
  return JSON.stringify([read, id, token, eventToken, userId, before, filter, order])
}

const copying = new Set<string>()

/**
 * Runs `work`, a query the offline copy refreshes, letting its read share a request with the others under way
 * (`sharedReads.ts`). A read a player waits on is not one of these, so it goes out at once on its own.
 */
export async function copied<T>(read: SavedCopyRead, data: unknown, work: () => Promise<T>) {
  const id = identity(read, data)
  copying.add(id)
  try {
    return await work()
  } finally {
    copying.delete(id)
  }
}

export const isCopying = (read: SavedCopyRead, data: unknown) => copying.has(identity(read, data))
