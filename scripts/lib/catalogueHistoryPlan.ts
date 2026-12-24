import { catalogueChanges, type ChangeSource } from '../../src/core/catalogueChanges'
import { appendHistory, type CatalogueHistoryEntry } from '../../src/core/catalogueHistory'

/** A point in time the history is told from: its id, the revisions it holds, and its time. */
export type HistoryPoint = { id: string; revisions: Record<string, string>; recordedAt: number }

/**
 * The entry for the change from one point to the next. It names the older point and the
 * newer one's revisions, never the newer one's id: a snapshot that carries its own history
 * cannot know the id its contents will hash to.
 */
export const historyEntry = (
  older: HistoryPoint,
  newer: HistoryPoint,
  changes: CatalogueHistoryEntry['changes'],
): CatalogueHistoryEntry => ({
  from: older.id,
  revisions: { ...newer.revisions },
  recordedAt: newer.recordedAt,
  changes,
})

/**
 * The history the next snapshot carries.
 *
 * It starts from the previous snapshot's own history, or from the seed when that snapshot
 * carries none, and gains the change between the two when both could be read. When the
 * previous snapshot could not be read at all, only the seed is left to carry, and when it
 * could be read but not compared, its history travels on unchanged: no change is recorded
 * that was not measured. Null means there is no history to write.
 */
export function nextHistory(input: {
  previous: { point: HistoryPoint; history: CatalogueHistoryEntry[] | null; source: ChangeSource | null } | null
  seed: CatalogueHistoryEntry[] | null
  next: { point: HistoryPoint; source: ChangeSource | null }
}): { history: CatalogueHistoryEntry[] | null; appended: CatalogueHistoryEntry | null; reason: string } {
  const { previous, seed, next } = input
  if (!previous) return { history: seed, appended: null, reason: 'the published snapshot could not be read, so only the seed is carried' }
  const base = previous.history ?? seed ?? []
  if (!previous.source || !next.source) {
    return {
      history: base.length ? base : null,
      appended: null,
      reason: 'the two snapshots could not both be compiled, so the history is carried unchanged',
    }
  }
  const entry = historyEntry(previous.point, next.point, catalogueChanges(previous.source, next.source))
  const history = appendHistory(base, entry)
  const appended = history.length > base.length ? entry : null
  return {
    history: history.length ? history : null,
    appended,
    reason: appended ? 'appended the change since the published snapshot' : 'nothing changed since the published snapshot',
  }
}
