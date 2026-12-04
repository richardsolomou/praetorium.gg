import fs from 'node:fs'
import path from 'node:path'
import { createInterface } from 'node:readline'
import { createGunzip } from 'node:zlib'
import { parseArgs } from 'node:util'
import { editionFamilyId } from '../src/core/catalogueEdition'
import { currentCatalogueFamilyId, currentDetachmentId, currentEntryId } from '../src/core/retiredCatalogueIds'
import { detachmentIds } from '../src/core/savedRoster'
import { u64 } from './lib/productionRosters'

/**
 * Measure only (P26): counts the stored lists whose IDs the discovery, profile, usage and played-army readers still read
 * through the retired-ID and migration maps: a book whose faction family moves (`currentCatalogueFamilyId` against
 * `editionFamilyId` alone), a fielded datasheet that moves (`currentEntryId`), or a Detachment that moves
 * (`currentDetachmentId`). History is battle `attach-roster` lists and sealed entry snapshots; current stored rosters are
 * counted beside them. Reads a local production copy (`scripts/fetchProductionCopy.ts`) and prints counts alone, never a
 * list, player, battle or entry ID. Writes nothing.
 *
 *   pnpm exec tsx scripts/measureHistoryIds.ts --copy data-dev/production-lists.ndjson.gz
 */
const { values } = parseArgs({ options: { copy: { type: 'string' } } })
if (!values.copy) throw new Error('Usage: measureHistoryIds.ts --copy <production copy>')

type List = { catalogueId: string; detachmentIds?: string[]; picks?: { entryId: string }[]; units?: { entryId?: string }[] }

const counts = new Map<string, number>()
const count = (label: string) => counts.set(label, (counts.get(label) ?? 0) + 1)
const month = (ms: number) => (Number.isFinite(ms) && ms > 0 ? new Date(ms).toISOString().slice(0, 7) : 'undated')

function measure(kind: string, list: List, at: number) {
  count(`${kind}: lists`)
  const book = list.catalogueId
  const moved = [
    ...(currentCatalogueFamilyId(book) !== editionFamilyId(book) ? ['faction family'] : []),
    ...([...(list.picks ?? []), ...(list.units ?? [])].some((unit) => unit.entryId && currentEntryId(unit.entryId, book) !== unit.entryId)
      ? ['fielded datasheet']
      : []),
    ...((list.detachmentIds ?? []).some((id) => currentDetachmentId(id, book) !== id) ? ['Detachment'] : []),
  ]
  for (const field of moved) count(`${kind}: moved ${field}`)
  if (!moved.length) return
  count(`${kind}: MOVED any`)
  count(`${kind}: moved any, ${month(at)}`)
}

function fielded(kind: string, roster: { built?: List } | undefined, at: number) {
  if (roster?.built) measure(kind, roster.built, at)
  else count(`${kind}: no built list, no IDs`)
}

const lines = createInterface({ input: fs.createReadStream(path.resolve(values.copy)).pipe(createGunzip()), crlfDelay: Infinity })
for await (const line of lines) {
  if (!line) continue
  const entry = JSON.parse(line) as { product?: string; rows?: Record<string, unknown>[] }
  for (const row of entry.rows ?? []) {
    try {
      if (entry.product === 'commands') {
        const body = JSON.parse(row.body as string) as { kind?: string; roster?: { built?: List } }
        if (body.kind === 'attach-roster') fielded('history, battle lists', body.roster, u64(row.at))
      } else if (entry.product === 'sealedEventEntries' && row.rosterSnapshot) {
        fielded('history, sealed snapshots', JSON.parse(row.rosterSnapshot as string) as { built?: List }, u64(row.submittedAt))
      } else if (entry.product === 'rosters') {
        measure(
          'current, stored rosters',
          {
            catalogueId: row.catalogueId as string,
            detachmentIds: [...detachmentIds((row.detachmentId as string | null) ?? null)],
            picks: JSON.parse(row.picks as string) as { entryId: string }[],
          },
          u64(row.updatedAt),
        )
      }
    } catch {
      count(`${entry.product}: UNPARSED row`)
    }
  }
}

for (const [label, value] of [...counts].sort(([a], [b]) => a.localeCompare(b))) console.log(`${label}: ${value}`)
