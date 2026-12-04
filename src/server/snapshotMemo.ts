import { RecentlyUsed } from '../core/collections'
import { app } from './app'

const memo = new RecentlyUsed<string, Promise<unknown>>(300)
let memoRevision: string | undefined

export const snapshotRevision = () => process.env.CATALOGUE_SNAPSHOT_ID ?? app().catalogue()?.index.revision

/**
 * One computed answer per input for every reader until the catalogue snapshot changes.
 *
 * Server-rendered reference pages call their reads in process, so HTTP caching never reaches them; a crawler
 * rendering a faction's datasheets one after another otherwise recomputes the same faction list for each page.
 * Answers are shared between callers and must not be mutated.
 */
/** The answer `memoUntilSnapshotChanges` holds for an input, without computing one. */
export const heldUntilSnapshotChanges = <T>(scope: string, input: unknown) =>
  memoRevision === snapshotRevision() ? (memo.get(`${scope}:${JSON.stringify(input)}`) as Promise<T> | undefined) : undefined

export function memoUntilSnapshotChanges<T>(scope: string, input: unknown, compute: () => Promise<T>): Promise<T> {
  const revision = snapshotRevision()
  if (!revision) return compute()
  if (revision !== memoRevision) {
    memo.clear()
    memoRevision = revision
  }
  const key = `${scope}:${JSON.stringify(input)}`
  const held = memo.get(key) as Promise<T> | undefined
  if (held) return held
  const pending = compute().catch((error: unknown) => {
    memo.delete(key)
    throw error
  })
  memo.set(key, pending)
  return pending
}
