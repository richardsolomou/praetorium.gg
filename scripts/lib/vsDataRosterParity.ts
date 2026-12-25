import fs from 'node:fs'
import { flooredPicks } from '../../src/core/printedDefaults'
import { historyList } from '../../src/core/historyIds'
import type { RosterPick } from '../../src/core/roster'
import type { FormatRuleId } from '../../src/core/battle'
import { listCopyRecords } from './productionListCopy'
import { deployedRosterIds, productionRosterSnapshotSchema, u64 } from './productionRosters'

/** A list as Praetorium keeps it: a saved roster, or one fielded into a battle or a sealed event. */
export type SavedList = {
  kind: 'roster' | 'battle' | 'sealed'
  id: string
  catalogueId: string
  detachmentIds: string[]
  disposition: string | null
  limit: number
  pointsBudget?: number | null
  picks: RosterPick[]
  waivedRules: FormatRuleId[]
  borrowedDetachmentId?: string | null
}

/** Every list in a local production copy (`scripts/fetchProductionCopy.ts`), or the saved rosters of a roster snapshot. */
export async function savedLists(file: string): Promise<SavedList[]> {
  if (!file.endsWith('.gz')) {
    const snapshot = productionRosterSnapshotSchema.parse(JSON.parse(fs.readFileSync(file, 'utf8')))
    return snapshot.rosters.map((stored) => ({ kind: 'roster', ...deployedRosterIds(stored) }))
  }
  const lists: SavedList[] = []
  const fielded = (kind: 'battle' | 'sealed', id: string, built: Record<string, unknown>) => {
    const picks = (built.picks as RosterPick[] | undefined) ?? []
    const read = historyList({
      catalogueId: built.catalogueId as string,
      detachmentIds: (built.detachmentIds as string[] | undefined) ?? [],
      // A battle folds a list fielded before choices started on their printed default with the cheapest of each.
      picks: kind === 'battle' && !built.printedDefaults ? flooredPicks(picks) : picks,
    })
    lists.push({
      kind,
      id,
      ...read,
      disposition: (built.disposition as string | null | undefined) ?? null,
      limit: built.limit as number,
      pointsBudget: (built.pointsBudget as number | undefined) ?? null,
      waivedRules: (built.waivedRules as FormatRuleId[] | undefined) ?? [],
    })
  }
  for await (const { product, rows } of listCopyRecords(file)) {
    for (const row of rows) {
      if (product === 'rosters') {
        const detachment = (row.detachmentId as string | null) ?? ''
        const stored = {
          id: row.id as string,
          catalogueId: row.catalogueId as string,
          detachmentIds: !detachment ? [] : detachment.startsWith('[') ? (JSON.parse(detachment) as string[]) : [detachment],
          disposition: (row.disposition as string | null) ?? null,
          limit: row.limit as number,
          picks: JSON.parse(row.picks as string) as RosterPick[],
          waivedRules: JSON.parse((row.waivedRules as string | null) ?? '[]') as FormatRuleId[],
          optionalRules: JSON.parse((row.optionalRules as string | null) ?? '[]') as never[],
          borrowedDetachmentId: (row.borrowedDetachmentId as string | null | undefined) ?? null,
          printedDefaults: row.printedDefaults === true,
          baseRosterId: null,
          source: 'praetorium' as const,
          createdAt: u64(row.createdAt),
          updatedAt: u64(row.updatedAt),
        }
        lists.push({ kind: 'roster', ...deployedRosterIds(stored) })
      }
      if (product === 'commands') {
        const body = JSON.parse(row.body as string) as { kind?: string; roster?: { built?: Record<string, unknown> } }
        if (body.kind === 'attach-roster' && body.roster?.built?.catalogueId)
          fielded('battle', `${row.battleId as string}/${row.seq as number}`, body.roster.built)
      }
      if (product === 'sealedEventEntries' && row.rosterSnapshot) {
        const snapshot = JSON.parse(row.rosterSnapshot as string) as { built?: Record<string, unknown> }
        if (snapshot.built?.catalogueId) fielded('sealed', row.key as string, snapshot.built)
      }
    }
  }
  return lists
}
