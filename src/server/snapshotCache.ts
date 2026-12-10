import { getRequest, setResponseHeader } from '@tanstack/react-start/server'
import { snapshotRevision } from './snapshotMemo'

/**
 * Runs a reference read and caches its direct response for an hour with the snapshot's ETag; SSR documents follow
 * `sharedPageCache` instead. A failed read is never cached, and neither is one the snapshot changed under: its answer may
 * come from the old snapshot, so the new revision's ETag would vouch for it until the next change.
 */
export async function cacheUntilSnapshotChanges<T>(work: () => Promise<T>): Promise<T> {
  const revision = process.env.NODE_ENV === 'production' ? snapshotRevision() : undefined
  const result = await work()
  if (!revision || revision !== snapshotRevision()) return result
  if (!new URL(getRequest().url).pathname.startsWith('/_serverFn/')) return result
  setResponseHeader('Cache-Control', 'public, max-age=3600')
  setResponseHeader('ETag', `"${revision}"`)
  return result
}
