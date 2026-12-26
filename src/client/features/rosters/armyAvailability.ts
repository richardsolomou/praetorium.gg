type Read = { status: 'pending' | 'error' | 'success'; faction: unknown }

/** Only the server answering that it has no such book means it was replaced: an unfinished or failed read says nothing about it. */
export function armyAvailability(catalogueId: string, read: Read, indexedIds: readonly string[] | undefined) {
  if (read.faction) return 'ready'
  if (catalogueId && read.status === 'pending') return 'loading'
  if (read.status === 'success' && indexedIds && !indexedIds.includes(catalogueId)) return 'replaced'
  return 'unavailable'
}
