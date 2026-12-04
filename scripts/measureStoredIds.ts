import fs from 'node:fs'
import path from 'node:path'
import { createInterface } from 'node:readline'
import { createGunzip } from 'node:zlib'
import { parseArgs } from 'node:util'
import { currentEntryId, currentRosterIds } from '../src/core/retiredCatalogueIds'
import type { RosterPick } from '../src/core/roster'
import { MAPPED } from './lib/rosterIdRewrite'
import { u64 } from './lib/productionRosters'

/**
 * Measure only (P25): counts, per book and per month, the stored unit loadouts and fielded lists (battle `attach-roster`
 * commands and sealed entry snapshots) holding an ID the edition folds, the retired-ID map or the roster migrations would
 * move. Reads a local production copy (`scripts/fetchProductionCopy.ts`) and prints counts and public book IDs alone, never
 * a list, player, battle or entry ID. Writes nothing.
 *
 *   pnpm exec tsx scripts/measureStoredIds.ts --copy data-dev/production-lists.ndjson.gz
 */
const { values } = parseArgs({ options: { copy: { type: 'string' } } })
if (!values.copy) throw new Error('Usage: measureStoredIds.ts --copy <production copy>')

type Built = { catalogueId: string; detachmentIds?: string[]; picks?: RosterPick[]; units?: { entryId?: string }[] }

const counts = new Map<string, number>()
const count = (label: string) => counts.set(label, (counts.get(label) ?? 0) + 1)
const month = (ms: number) => (Number.isFinite(ms) && ms > 0 ? new Date(ms).toISOString().slice(0, 7) : 'undated')
const mapped = (pick: RosterPick) => JSON.stringify(MAPPED.map((field) => pick[field] ?? null))

/** Which of a list's stored IDs the maps move: its book, Detachments, picks' mapped fields, or built units' datasheets. */
function moved(list: { catalogueId: string; detachmentIds: string[]; picks: RosterPick[]; units?: { entryId?: string }[] }) {
  const read = currentRosterIds({ catalogueId: list.catalogueId, detachmentIds: list.detachmentIds, picks: list.picks })
  return [
    ...(read.catalogueId !== list.catalogueId ? ['book'] : []),
    ...(JSON.stringify(read.detachmentIds) !== JSON.stringify(list.detachmentIds) ? ['Detachments'] : []),
    ...(read.picks.some((pick, at) => mapped(pick) !== mapped(list.picks[at]!)) ? ['picks'] : []),
    ...((list.units ?? []).some((unit) => unit.entryId && currentEntryId(unit.entryId, list.catalogueId) !== unit.entryId)
      ? ['units']
      : []),
  ]
}

function measure(kind: string, list: Parameters<typeof moved>[0], at: number) {
  count(`${kind}: stored`)
  const fields = moved(list)
  if (!fields.length) return
  const book = currentRosterIds({ catalogueId: list.catalogueId, detachmentIds: [] }).catalogueId
  count(`${kind}: MOVED`)
  for (const field of fields) count(`${kind}: moved field ${field}`)
  count(`${kind}: moved, book ${book}`)
  count(`${kind}: moved, ${month(at)}`)
}

function measureFielded(kind: string, roster: { built?: Built } | undefined, at: number) {
  if (!roster) return count(`${kind}: no roster`)
  const built = roster.built
  if (!built) return count(`${kind}: text only, no IDs`)
  measure(
    kind,
    { catalogueId: built.catalogueId, detachmentIds: built.detachmentIds ?? [], picks: built.picks ?? [], units: built.units },
    at,
  )
}

const lines = createInterface({ input: fs.createReadStream(path.resolve(values.copy)).pipe(createGunzip()), crlfDelay: Infinity })
for await (const line of lines) {
  if (!line) continue
  const entry = JSON.parse(line) as { product?: string; rows?: Record<string, unknown>[] }
  for (const row of entry.rows ?? []) {
    if (entry.product === 'unitLoadouts') {
      const joined = row.joined ? (JSON.parse(row.joined as string) as RosterPick[]) : []
      const picks = [JSON.parse(row.pick as string) as RosterPick, ...joined]
      measure('(a) loadouts', { catalogueId: row.catalogueId as string, detachmentIds: [], picks }, u64(row.createdAt))
    } else if (entry.product === 'commands') {
      let body: { kind?: string; roster?: { built?: Built } }
      try {
        body = JSON.parse(row.body as string) as typeof body
      } catch {
        count('battle commands: UNPARSED body')
        continue
      }
      if (body.kind === 'attach-roster') measureFielded('battle attach-roster', body.roster, u64(row.at))
    } else if (entry.product === 'sealedEventEntries' && row.rosterSnapshot) {
      const kind = row.unsealedAt ? 'sealed snapshots, unsealed' : 'sealed snapshots, still sealed'
      try {
        measureFielded(kind, JSON.parse(row.rosterSnapshot as string) as { built?: Built }, u64(row.submittedAt))
      } catch {
        count(`${kind}: UNPARSED snapshot`)
      }
    }
  }
}

// (b) is the per-month split of each MOVED count: a recent month means retired IDs still arrive.
for (const [label, value] of [...counts].sort(([a], [b]) => a.localeCompare(b))) console.log(`${label}: ${value}`)
