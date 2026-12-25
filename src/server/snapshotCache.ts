import { getRequest, setResponseHeader } from '@tanstack/react-start/server'
import { snapshotRevision } from './snapshotMemo'

/**
 * A read the snapshot changed under is never cached, as its answer may come from the old snapshot and the new
 * revision's ETag would vouch for it; SSR documents follow `sharedPageCache` instead.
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
