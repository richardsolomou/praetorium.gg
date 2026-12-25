import { catalogueChanges, type ChangeSource } from '../../src/core/catalogueChanges'
import { appendHistory, type CatalogueHistoryEntry } from '../../src/core/catalogueHistory'

export type HistoryPoint = { id: string; revisions: Record<string, string>; recordedAt: number }

/**
 * Names the newer point's revisions, never its id: a snapshot carrying its own history cannot know the id its contents will hash
 * to.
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
 * A change is recorded only when both snapshots could be read; an unreadable previous one leaves the seed, and an uncomparable
 * one its own history unchanged. Null means there is nothing to write.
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
