import type { SavedCopyRead } from '../../server/functions/savedCopies'

type Input = Partial<Record<'id' | 'token' | 'eventToken' | 'userId' | 'before' | 'filter' | 'order', unknown>>

/** Every input that changes what a read asks for. */
const identity = (read: SavedCopyRead, data?: unknown) => {
  const { id, token, eventToken, userId, before, filter, order } = (data ?? {}) as Input
  return JSON.stringify([read, id, token, eventToken, userId, before, filter, order])
}

const copying = new Set<string>()

/**
 * Only for queries the offline copy refreshes, which may share a request (`sharedReads.ts`); a read a player waits on
 * goes out at once on its own.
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
