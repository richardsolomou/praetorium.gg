import type { SavedCopyRead } from '../../contracts/savedCopies'

/** What tells one call of a read from another, for the reads that take input. */
const IDENTITIES: Partial<Record<SavedCopyRead, (data: any) => unknown[]>> = {
  rosterAccess: ({ id }) => [id],
  openBattle: ({ token }) => [token],
  openSealedEvent: ({ token }) => [token],
  openSealedEventRoster: ({ token, eventToken, userId }) => [token, eventToken, userId],
}
const identity = (read: SavedCopyRead, data: unknown) => JSON.stringify([read, ...(IDENTITIES[read]?.(data) ?? [])])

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
