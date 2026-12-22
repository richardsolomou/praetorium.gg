import fs from 'node:fs'
import { createGunzip } from 'node:zlib'
import { createInterface } from 'node:readline'
import { flooredPicks } from '../../src/core/printedDefaults'
import { currentRosterIds } from '../../src/core/retiredCatalogueIds'
import { historyList } from '../../src/core/historyIds'
import type { RosterPick } from '../../src/core/roster'
import type { FormatRuleId } from '../../src/core/battle'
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

type RosterRow = {
  kind: SavedList['kind']
  id: string
  edition: string
  /** Why the roster or a unit of it reads as no VS Data roster, such as a datasheet still on BSData. */
  gaps: string[]
  /** `fieldManual` is the price with every datasheet on the field manual, as before VS Data priced lists. */
  points: { today: number; fieldManual: number; vsData: number } | null
  /** Units whose price differs, as `name: today against VS Data`. */
  units: string[]
  /** Units VS Data prices differently from the field manual, as `name: field manual to today`. */
  repriced?: string[]
  /** Errors the list has under VS Data's prices and not the field manual's, or the reverse. */
  errorsChanged?: string[]
  legal: { today: boolean; vsData: boolean }
  /** What VS Data's checker reports, by code, and in its words. */
  problems: VsProblemCode[]
  messages?: string[]
  /** What today's checks that VS Data's replaces report. */
  errors: string[]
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
  const lines = createInterface({ input: fs.createReadStream(file).pipe(createGunzip()), crlfDelay: Infinity })
  for await (const line of lines) {
    if (!line) continue
    const entry = JSON.parse(line) as { product?: string; rows?: Record<string, unknown>[] }
    for (const row of entry.rows ?? []) {
      if (entry.product === 'rosters') {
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
      if (entry.product === 'commands') {
        const body = JSON.parse(row.body as string) as { kind?: string; roster?: { built?: Record<string, unknown> } }
        if (body.kind === 'attach-roster' && body.roster?.built?.catalogueId)
          fielded('battle', `${row.battleId as string}/${row.seq as number}`, body.roster.built)
      }
      if (entry.product === 'sealedEventEntries' && row.rosterSnapshot) {
        const snapshot = JSON.parse(row.rosterSnapshot as string) as { built?: Record<string, unknown> }
        if (snapshot.built?.catalogueId) fielded('sealed', row.key as string, snapshot.built)
      }
    }
  }
  return lists
}

/**
 * When the backup a local production copy was restored from captured the database, before its freeze, from the copy's
 * closing record: everything saved before it is in the copy.
 */
export async function copiedAtOf(file: string): Promise<string> {
  let copiedAt: string | undefined
  const lines = createInterface({ input: fs.createReadStream(file).pipe(createGunzip()), crlfDelay: Infinity })
  for await (const line of lines) if (line.startsWith('{"end"')) copiedAt = (JSON.parse(line) as { capturedAt?: string }).capturedAt
  if (!copiedAt) throw new Error(`${file} does not say when its backup captured the database; fetch a copy of a newer backup`)
  return copiedAt
}

/** A saved unit loadout as a pick list: its own unit first, then the units joined with it. */
export type SavedLoadout = { id: string; catalogueId: string; picks: RosterPick[] }

/** Every saved unit loadout in a local production copy, read against current IDs as a roster saved then would be. */
export async function savedLoadouts(file: string): Promise<SavedLoadout[]> {
  if (!file.endsWith('.gz')) return []
  const loadouts: SavedLoadout[] = []
  const lines = createInterface({ input: fs.createReadStream(file).pipe(createGunzip()), crlfDelay: Infinity })
  for await (const line of lines) {
    if (!line) continue
    const entry = JSON.parse(line) as { product?: string; rows?: Record<string, unknown>[] }
    if (entry.product !== 'unitLoadouts') continue
    for (const row of entry.rows ?? []) {
      const picks = [JSON.parse(row.pick as string) as RosterPick, ...(JSON.parse((row.joined as string | null) ?? '[]') as RosterPick[])]
      const read = currentRosterIds({ catalogueId: row.catalogueId as string, detachmentIds: [], picks, updatedAt: u64(row.createdAt) })
      loadouts.push({ id: row.id as string, catalogueId: read.catalogueId, picks: [...read.picks] })
    }
  }
  return loadouts
}
