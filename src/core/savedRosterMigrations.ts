import { z } from 'zod'
import { flooredPicks } from './printedDefaults'
import type { RosterPick } from './roster'

export function migrateStoredRoster<
  T extends {
    name: string
    catalogueId: string
    automaticName?: boolean | null
    locked?: boolean | null
    detachmentId?: string | null
    borrowedDetachmentId?: string | null
    picks: string
    prep?: string | null
    updatedAt?: bigint | number
    /** Saved by code that starts a choice on its printed default; a row without it gets `floor` on every unit, once. */
    printedDefaults?: boolean | null
  },
>(row: T) {
  if (row.picks.length > 1_000_000 || (row.prep?.length ?? 0) > 100_000 || (row.detachmentId?.length ?? 0) > 1_000)
    throw new Error('Saved roster exceeds migration limits')
  const savedPicks = z.array(z.record(z.string(), z.unknown())).parse(JSON.parse(row.picks)) as unknown as RosterPick[]
  const prep = row.prep ? z.record(z.string(), z.unknown()).parse(JSON.parse(row.prep)) : null
  const detachments = row.detachmentId
    ? row.detachmentId.startsWith('[')
      ? z.array(z.string()).parse(JSON.parse(row.detachmentId))
      : [row.detachmentId]
    : []
  const picks = row.printedDefaults ? savedPicks : flooredPicks(savedPicks)
  // A stored roster holds current IDs, which it keeps as stored; it carries no retired field (the device still drops
  // them, `migrateSavedRoster`), and no rules version is dated by when a list was saved.
  const migrated = { picks, prep }
  return {
    ...row,
    printedDefaults: true,
    automaticName: row.automaticName ?? !row.name,
    locked: row.locked ?? false,
    detachmentId: JSON.stringify(detachments),
    picks: JSON.stringify(migrated.picks) === JSON.stringify(savedPicks) ? row.picks : JSON.stringify(migrated.picks),
    prep: JSON.stringify(migrated.prep) === JSON.stringify(prep) ? row.prep : JSON.stringify(migrated.prep),
  }
}
