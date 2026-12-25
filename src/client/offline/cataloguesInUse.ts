import type { Query, QueryClient } from '@tanstack/react-query'
import type { LocalState } from '../../contracts/localState'
import { localWorkKey } from '../queries/queryKeys'
import { PUBLIC_REFERENCE_QUERIES } from '../../contracts/appSnapshot'

/** Every `catalogueId` in `value`, which is how saved rosters and battles name their faction and pin their rules version. */
export function cataloguesIn(value: unknown, found = new Set<string>(), depth = 0): Set<string> {
  if (depth > 64 || !value || typeof value !== 'object') return found
  for (const [key, child] of Object.entries(value)) {
    if (key === 'catalogueId' && typeof child === 'string') found.add(child)
    else cataloguesIn(child, found, depth + 1)
  }
  return found
}

const scanned = new WeakMap<object, ReadonlySet<string>>()

/** The catalogues a query's answer names. The work saved on the device is read a document at a time, each only once. */
export function cataloguesOf({ queryKey, state: { data } }: Pick<Query, 'queryKey' | 'state'>, found = new Set<string>()) {
  if (queryKey[0] !== localWorkKey()[0] || !data) return cataloguesIn(data, found)
  const { documents, operations, sending } = data as LocalState
  for (const document of Object.values(documents)) {
    if (typeof document.data !== 'object' || document.data === null) continue
    let named = scanned.get(document.data)
    if (!named) scanned.set(document.data, (named = cataloguesIn(document.data)))
    for (const id of named) found.add(id)
  }
  return cataloguesIn([operations, sending], found)
}

/** Catalogues this device holds rosters or battles on: its loaded account data and any guest draft. */
export async function cataloguesInUse(client: QueryClient) {
  // Imported here: the guest draft store reads the retired rules table, which every page's first bundle leaves out.
  const { peekGuestDraft } = await import('../features/rosters/guestDraft')
  const found = cataloguesIn(peekGuestDraft())
  for (const query of client.getQueryCache().getAll())
    if (!PUBLIC_REFERENCE_QUERIES.has(String(query.queryKey[0]))) cataloguesOf(query, found)
  return found
}
