import fs from 'node:fs'
import path from 'node:path'
import { createInterface } from 'node:readline'
import { createGunzip } from 'node:zlib'
import { parseArgs } from 'node:util'
import { catalogueEditionId } from '../src/core/catalogueEdition'
import { currentRosterIds } from '../src/core/retiredCatalogueIds'
import type { RosterPick } from '../src/core/roster'
import { migrateStoredRoster } from '../src/core/savedRosterMigrations'
import { catalogueEditionLoaders } from '../src/server/catalogueEditions'
import { calculateRosterPrice, savedRosterPriceInput } from '../src/shared/pricing'
import { loadSnapshot } from './lib/catalogueSnapshotLoad'
import { requiredEnv } from './lib/requiredEnv'
import { convertRetiredList, type RosterConversions, sendRosterConversions, type StoredList } from './lib/retiredRosterConversion'

/**
 * Moves every saved roster, variant and archived list on a rules version before the current one to the current rules,
 * through `convertRetiredList`. `--copy` converts a local production copy (`scripts/fetchProductionCopy.ts`) in memory
 * and prints counts only, never a list, player or ID, as the gate before a production run. `--send` then writes the
 * conversions to that database as the operator, 20 lists a transaction; a list saved since the copy was taken is skipped
 * and keeps its retired rules version:
 *
 *   pnpm exec tsx scripts/convertRetiredRosters.ts [catalogue directory] --copy data-dev/production-lists.ndjson.gz
 *   SPACETIME_URL=… SPACETIME_OPERATOR_TOKEN=… pnpm exec tsx scripts/convertRetiredRosters.ts --copy … --send production
 */
const { values, positionals } = parseArgs({
  options: { copy: { type: 'string' }, send: { type: 'string' } },
  allowPositionals: true,
})
if (!values.copy || (values.send && values.send !== 'production' && values.send !== 'staging'))
  throw new Error('Usage: convertRetiredRosters.ts [catalogue directory] --copy <production copy> [--send production|staging]')
const started = Date.now()
const directory = path.resolve(positionals[0] ?? 'catalogue-data')
const { catalogue, rules } = loadSnapshot(directory)
const editions = catalogueEditionLoaders(
  directory,
  () => catalogue,
  () => rules,
)
const price = (list: StoredList) => {
  const loaded = editions.catalogueFor(list.catalogueId)
  return loaded && calculateRosterPrice(savedRosterPriceInput(list), loaded, editions.rulesFor(list.catalogueId))
}
const detachmentsOffered = (catalogueId: string) =>
  editions
    .catalogueFor(catalogueId)
    ?.detachments.get(catalogueId)
    ?.options.map((option) => option.id) ?? []
const retired = (catalogueId: string) => editions.catalogueFor(catalogueId)?.edition?.status === 'retired'

// The copy writes a u64 column as `{ $u64: "…" }`.
const u64 = (field: unknown) => Number((field as { $u64: string }).$u64)

const conversions: RosterConversions = []
const counts = new Map<string, number>()
const count = (label: string, by = 1) => counts.set(label, (counts.get(label) ?? 0) + by)

const lines = createInterface({ input: fs.createReadStream(path.resolve(values.copy)).pipe(createGunzip()), crlfDelay: Infinity })
for await (const line of lines) {
  if (!line) continue
  const entry = JSON.parse(line) as { product?: string; rows?: Record<string, unknown>[] }
  for (const row of entry.rows ?? []) {
    if (entry.product === 'unitLoadouts') {
      const picks = [JSON.parse(row.pick as string) as RosterPick]
      const read = currentRosterIds({ catalogueId: row.catalogueId as string, detachmentIds: [], picks, updatedAt: u64(row.createdAt) })
      if (retired(read.catalogueId)) count('loadouts on a retired rules version')
      continue
    }
    if (entry.product !== 'rosters') continue
    const migrated = migrateStoredRoster({
      name: '',
      catalogueId: row.catalogueId as string,
      detachmentId: (row.detachmentId as string | null) ?? null,
      borrowedDetachmentId: (row.borrowedDetachmentId as string | null) ?? null,
      picks: row.picks as string,
      printedDefaults: (row.printedDefaults as boolean | null) ?? null,
      updatedAt: u64(row.updatedAt),
    })
    const read = currentRosterIds({
      catalogueId: migrated.catalogueId,
      detachmentIds: JSON.parse(migrated.detachmentId) as string[],
      borrowedDetachmentId: migrated.borrowedDetachmentId,
      picks: JSON.parse(migrated.picks) as RosterPick[],
    })
    if (!retired(read.catalogueId)) continue
    const kind = row.archived ? 'archived' : row.baseRosterId ? 'variant' : 'roster'
    const version = catalogueEditionId(read.catalogueId)!
    count(`lists: ${version} ${kind}`)
    const storedPicks = JSON.parse(row.picks as string) as RosterPick[]
    try {
      const stored: StoredList = {
        ...read,
        disposition: (row.disposition as string | null) ?? null,
        limit: row.limit as number,
        waivedRules: JSON.parse((row.waivedRules as string | null) ?? '[]') as StoredList['waivedRules'],
        optionalRules: JSON.parse((row.optionalRules as string | null) ?? '[]') as StoredList['optionalRules'],
      }
      const before = price(stored)!
      const converted = convertRetiredList(stored, price, detachmentsOffered)
      const { record, unavailable } = converted
      // A pick the current rules cannot field keeps the stored row's own bytes, not the read the conversion started from.
      const list = {
        ...converted.list,
        picks: converted.list.picks.map((pick, index) => (unavailable.includes(index) ? storedPicks[index]! : pick)),
      }
      const after = price(list)!
      count('picks', list.picks.length)
      count('picks unavailable', unavailable.length)
      for (const index of unavailable)
        if (JSON.stringify(list.picks[index]) !== JSON.stringify(storedPicks[index])) count('BREACH: unavailable pick changed')
      const names = (units: typeof before.units) => units.flatMap((unit) => unit.enhancements)
      count('Enhancements before', names(before.units).length)
      count('Enhancements after', names(after.units).length)
      for (const lost of record.repick.enhancements) count(`Enhancement to re-pick: ${lost.name}`)
      for (const name of names(after.units)) if (name === 'Linebreaker Onslaught') count('Linebreaker Onslaught kept')
      const warlordBefore = before.units.some((unit) => unit.toggles.some((toggle) => toggle.name === 'Warlord' && toggle.selected))
      const warlordAfter = after.units.some((unit) => unit.toggles.some((toggle) => toggle.name === 'Warlord' && toggle.selected))
      if (warlordBefore) count('Warlord before')
      if (warlordAfter) count('Warlord after')
      if (record.repick.warlord) count(`Warlord lost: ${record.repick.warlord.name}`)
      // A Warlord toggle the pick still stores but pricing does not count, the chip that shows beside "needs a Warlord".
      if (!warlordAfter && list.picks.some((pick) => Object.values(pick.toggles ?? {}).some(Boolean)) && warlordBefore)
        count('Warlord stored but not counted')
      if (record.dispositionBefore !== record.dispositionAfter)
        count(`force disposition: ${record.dispositionBefore ?? 'none'} → ${record.dispositionAfter ?? 'none'}`)
      for (const detachment of record.repick.detachments) count(`Detachment to re-pick: ${detachment.name}`)
      if (record.repick.detachments.length) count('lists with a Detachment to re-pick')
      for (const unit of record.repick.units) count(`unit to re-pick: ${unit.name}`)
      if (record.pointsBefore !== record.pointsAfter) count('lists whose points change')
      conversions.push({
        rosterId: row.id as string,
        userId: row.userId as string,
        updatedAt: u64(row.updatedAt),
        catalogueId: list.catalogueId,
        detachmentIds: list.detachmentIds,
        borrowedDetachmentId: list.borrowedDetachmentId ?? null,
        disposition: list.disposition,
        picks: JSON.stringify(list.picks),
        record,
      })
    } catch {
      count('EXCEPTION: list did not convert')
    }
  }
}
for (const [label, value] of [...counts].toSorted(([a], [b]) => a.localeCompare(b))) console.log(`${label}: ${value}`)
console.log(`seconds: ${Math.round((Date.now() - started) / 1000)}`)

if (values.send) {
  // Saved unit loadouts have no conversion of their own, and a list that did not convert cleanly is not sent half-done.
  const blocking = [...counts.keys()].filter((label) => /^(BREACH|EXCEPTION|loadouts on a retired)/.test(label))
  if (blocking.length) throw new Error(`Not sending: ${blocking.join(', ')}`)
  const connection = {
    url: requiredEnv('SPACETIME_URL'),
    database: `praetorium-${values.send}`,
    token: requiredEnv('SPACETIME_OPERATOR_TOKEN'),
    headers: process.env.SPACETIME_ACCESS_CLIENT_ID
      ? {
          'CF-Access-Client-Id': process.env.SPACETIME_ACCESS_CLIENT_ID,
          'CF-Access-Client-Secret': requiredEnv('SPACETIME_ACCESS_CLIENT_SECRET'),
        }
      : undefined,
  }
  const totals = await sendRosterConversions(connection, conversions)
  console.log(`sent: ${totals.converted} converted, ${totals.skipped} skipped as saved since the copy`)
  console.log(`seconds with sending: ${Math.round((Date.now() - started) / 1000)}`)
}
