import { hash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { createInterface } from 'node:readline'
import { createGunzip } from 'node:zlib'
import { parseArgs } from 'node:util'
import { catalogueEditionId } from '../src/core/catalogueEdition'
import { currentRosterIds } from '../src/core/retiredCatalogueIds'
import type { RosterPick } from '../src/core/roster'
import type { LoadoutConversions } from '../src/core/rosterConversions'
import { savedPicksPinSchema, savedPickTranslations, translatesSavedAt, withVsPicks } from '../src/core/savedPicks'
import { migrateStoredRoster } from '../src/core/savedRosterMigrations'
import type { UnitLoadout } from '../src/core/unitLoadouts'
import { readCatalogueComposition } from '../src/server/catalogueComposition'
import { catalogueEditionLoaders } from '../src/server/catalogueEditions'
import { rosterFromRow } from '../src/server/rosterPersistence'
import rawPin from '../src/shared/savedPicks.pin.json' with { type: 'json' }
import { calculateRosterPrice, savedRosterPriceInput } from '../src/shared/pricing'
import { loadSnapshot } from './lib/catalogueSnapshotLoad'
import { u64 } from './lib/productionRosters'
import { connect, databaseUrl } from '../src/db/database'
import { vsDefinitionsIn } from './lib/savedPickTranslation'
import { unavailablePickBreached, unavailablePickOn } from './lib/rosterIdRewrite'
import {
  carriedDefaults,
  convertedLoadout,
  convertRetiredList,
  type RosterConversions,
  sendLoadoutConversions,
  sendRosterConversions,
  type StoredList,
  unitPointsAddUp,
  vsDetachmentOf,
} from './lib/retiredRosterConversion'

/**
 * Moves every saved roster, variant and archived list on a rules version before the current one to the current rules,
 * through `convertRetiredList`, and every saved unit loadout on one through `convertedLoadout`. `--copy` converts a local production copy (`scripts/fetchProductionCopy.ts`) in memory
 * and prints counts only, never a list, player or ID, as the gate before a production run. `--send` then writes the
 * conversions to `DATABASE_URL`, 20 lists or loadouts a transaction; one saved or changed since the copy was taken is
 * skipped and keeps its retired rules version. `--translations` is the saved-pick translations file the server serves
 * (`saved-picks/<sha256>.json`, or `scripts/translateSavedPicks.ts`'s `data-dev/saved-picks.json` for a gate); sending
 * takes only the pinned one:
 *
 *   pnpm exec tsx scripts/convertRetiredRosters.ts [catalogue directory] --copy data-dev/production-lists.ndjson.gz --translations …
 *   DATABASE_URL=… pnpm exec tsx scripts/convertRetiredRosters.ts --copy … --translations … --send
 */
const { values, positionals } = parseArgs({
  options: { copy: { type: 'string' }, translations: { type: 'string' }, send: { type: 'boolean' } },
  allowPositionals: true,
})
if (!values.copy || !values.translations)
  throw new Error('Usage: convertRetiredRosters.ts [catalogue directory] --copy <production copy> --translations <saved picks> [--send]')
const savedPicksPin = savedPicksPinSchema.parse(rawPin)
const translationBytes = fs.readFileSync(path.resolve(values.translations))
const pinnedTranslations = hash('sha256', translationBytes) === savedPicksPin.sha256
if (values.send && !pinnedTranslations) throw new Error('Sending takes only the pinned saved-pick translations')
const translationOf = savedPickTranslations(JSON.parse(translationBytes.toString('utf8')))
const started = Date.now()
const directory = path.resolve(positionals[0] ?? 'catalogue-data')
const { catalogue, rules } = loadSnapshot(directory)
const baseEdition = readCatalogueComposition(directory)?.editions.find((entry) => entry.base)?.edition.id
if (!baseEdition) throw new Error(`${directory} has no current rules version`)
const definitionsOf = vsDefinitionsIn(directory)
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
// A book on a named rules version that does not load cannot be told retired or not, so it blocks sending.
const unloaded = (catalogueId: string) => Boolean(catalogueEditionId(catalogueId)) && !editions.catalogueFor(catalogueId)

const conversions: RosterConversions = []
const loadoutConversions: LoadoutConversions = []
const counts = new Map<string, number>()
const count = (label: string, by = 1) => counts.set(label, (counts.get(label) ?? 0) + by)

const lines = createInterface({ input: fs.createReadStream(path.resolve(values.copy)).pipe(createGunzip()), crlfDelay: Infinity })
for await (const line of lines) {
  if (!line) continue
  const entry = JSON.parse(line) as { product?: string; rows?: Record<string, unknown>[] }
  for (const row of entry.rows ?? []) {
    if (entry.product === 'unitLoadouts') {
      const createdAt = u64(row.createdAt)
      const joined = row.joined ? (JSON.parse(row.joined as string) as RosterPick[]) : undefined
      const stored = [JSON.parse(row.pick as string) as RosterPick, ...(joined ?? [])]
      // Read as a loadout is served (`servedLoadout`), so it moves from what its owner sees.
      const read = currentRosterIds({ catalogueId: row.catalogueId as string, detachmentIds: [], picks: stored, updatedAt: createdAt })
      if (unloaded(read.catalogueId)) count('UNLOADED: loadout on a book that does not load')
      if (!retired(read.catalogueId)) continue
      count(`loadouts: ${catalogueEditionId(read.catalogueId)!}`)
      try {
        const [pick, ...rest] = read.picks
        const converted = convertedLoadout(
          { catalogueId: read.catalogueId, pick: pick!, ...(joined ? { joined: rest as NonNullable<UnitLoadout['joined']> } : {}) },
          translatesSavedAt(savedPicksPin.copiedAt, createdAt) ? translationOf : undefined,
        )
        const moved = [converted.pick, ...(converted.joined ?? [])]
        count('loadout units given their served translation', moved.filter((unit, at) => unit.vs && !stored[at]!.vs).length)
        loadoutConversions.push({
          loadoutId: row.id as string,
          userId: row.userId as string,
          read: { catalogueId: row.catalogueId as string, pick: row.pick as string, joined: (row.joined as string | null) ?? null },
          catalogueId: converted.catalogueId,
          pick: JSON.stringify(converted.pick),
          joined: converted.joined ? JSON.stringify(converted.joined) : null,
        })
      } catch {
        count('EXCEPTION: loadout did not convert')
      }
      continue
    }
    if (entry.product !== 'rosters') continue
    const updatedAt = u64(row.updatedAt)
    const rulesVersion = catalogueEditionId(row.catalogueId as string)
    // The conversion moves the list's version past the copy the translations read, so, as every other write does, each
    // pick first keeps the translation its owner is served as its own `vs`.
    const served =
      rulesVersion && translatesSavedAt(savedPicksPin.copiedAt, updatedAt)
        ? withVsPicks(
            rosterFromRow({ ...row, createdAt: u64(row.createdAt), updatedAt } as unknown as Parameters<typeof rosterFromRow>[0]),
            rulesVersion,
            translationOf,
          )
        : null
    const rawPicks = JSON.parse(row.picks as string) as RosterPick[]
    const storedPicks = rawPicks.map((pick, at) => {
      const vs = served?.picks[at]?.vs
      return vs && !pick.vs ? { ...pick, vs } : pick
    })
    const migrated = migrateStoredRoster({
      name: '',
      catalogueId: row.catalogueId as string,
      detachmentId: (row.detachmentId as string | null) ?? null,
      borrowedDetachmentId: (row.borrowedDetachmentId as string | null) ?? null,
      picks: JSON.stringify(storedPicks),
      printedDefaults: (row.printedDefaults as boolean | null) ?? null,
      updatedAt,
    })
    const read = currentRosterIds({
      catalogueId: migrated.catalogueId,
      detachmentIds: JSON.parse(migrated.detachmentId) as string[],
      borrowedDetachmentId: migrated.borrowedDetachmentId,
      picks: JSON.parse(migrated.picks) as RosterPick[],
    })
    if (unloaded(read.catalogueId)) count('UNLOADED: list on a book that does not load')
    if (!retired(read.catalogueId)) continue
    const kind = row.archived ? 'archived' : row.baseRosterId ? 'variant' : 'roster'
    const version = catalogueEditionId(read.catalogueId)!
    count(`lists: ${version} ${kind}`)
    count('picks given their served translation', storedPicks.filter((pick, at) => pick !== rawPicks[at]).length)
    try {
      const stored: StoredList = {
        ...read,
        disposition: (row.disposition as string | null) ?? null,
        limit: row.limit as number,
        waivedRules: JSON.parse((row.waivedRules as string | null) ?? '[]') as StoredList['waivedRules'],
        optionalRules: JSON.parse((row.optionalRules as string | null) ?? '[]') as StoredList['optionalRules'],
      }
      const before = price(stored)!
      const carry = carriedDefaults(stored, before, {
        definitionsOf,
        base: { edition: baseEdition, index: catalogue.index },
        loaded: editions.catalogueFor(stored.catalogueId)!,
      })
      const converted = convertRetiredList(stored, price, detachmentsOffered, carry)
      const { record, unavailable } = converted
      // A pick the current rules cannot field keeps its stored bytes, served translation and selections, with only the IDs
      // the maps move read on the list's new book, so the list stores no ID a read would still move.
      const list = {
        ...converted.list,
        picks: converted.list.picks.map((pick, index) =>
          unavailable.includes(index) ? unavailablePickOn(storedPicks[index]!, converted.list.catalogueId, stored.catalogueId) : pick,
        ),
      }
      const after = price(list)!
      count('picks', list.picks.length)
      count('picks unavailable', unavailable.length)
      for (const index of unavailable)
        if (unavailablePickBreached(list.picks[index]!, storedPicks[index]!, list.catalogueId)) count('BREACH: unavailable pick changed')
      const names = (units: typeof before.units) => units.flatMap((unit) => unit.enhancements)
      count('Enhancements before', names(before.units).length)
      count('Enhancements after', names(after.units).length)
      for (const lost of record.repick.enhancements)
        count(`Enhancement to re-pick: ${lost.name ?? `unnamed, on ${stored.picks[lost.pick]?.entryId ?? 'a pick'}`}`)
      for (const name of names(after.units)) if (name === 'Linebreaker Onslaught') count('Linebreaker Onslaught kept')
      const warlordBefore = before.units.some((unit) => unit.toggles.some((toggle) => toggle.name === 'Warlord' && toggle.selected))
      const warlordAfter = after.units.some((unit) => unit.toggles.some((toggle) => toggle.name === 'Warlord' && toggle.selected))
      if (warlordBefore) count('Warlord before')
      if (warlordAfter) count('Warlord after')
      const { warlord: lostWarlord } = record.repick
      if (lostWarlord)
        count(`Warlord lost (${lostWarlord.cause}): ${lostWarlord.name ?? stored.picks[lostWarlord.pick]?.entryId ?? 'unnamed'}`)
      // A Warlord toggle the pick still stores but pricing does not count, the chip that shows beside "needs a Warlord".
      if (!warlordAfter && list.picks.some((pick) => Object.values(pick.toggles ?? {}).some(Boolean)) && warlordBefore)
        count('Warlord stored but not counted')
      if (record.dispositionBefore !== record.dispositionAfter)
        count(`force disposition: ${record.dispositionBefore ?? 'none'} → ${record.dispositionAfter ?? 'none'}`)
      for (const detachment of record.repick.detachments) count(`Detachment to re-pick: ${detachment.name ?? detachment.id}`)
      const book = editions.catalogueFor(list.catalogueId)?.index.catalogues.get(list.catalogueId)?.name ?? 'unnamed book'
      for (const [at, id] of list.detachmentIds.entries())
        if (id !== stored.detachmentIds[at] && !record.repick.detachments.some((detachment) => detachment.id === id))
          count(`Detachment carried in ${book}: ${vsDetachmentOf(id) ?? id}`)
      if (record.repick.detachments.length) count('lists with a Detachment to re-pick')
      for (const unit of record.repick.units) count(`unit to re-pick: ${unit.name ?? unit.entryId ?? 'unnamed'}`)
      const nameOf = (index: number) => before.units.find((unit) => unit.key === index)?.name ?? 'unpriced'
      // The record names none of these where the retired rules could not; the count keeps each apart by its stored entry ID.
      const labelOf = (unit: { pick: number; name?: string }) => unit.name ?? stored.picks[unit.pick]?.entryId ?? nameOf(unit.pick)
      for (const unit of record.carried) count(`default loadout carried: ${labelOf(unit)}`)
      for (const unit of record.repick.wargear) count(`default loadout changed, to re-pick: ${labelOf(unit)}`)
      for (const index of carry.underChoices) count(`default loadout changed under a stored choice: ${nameOf(index)}`)
      if (record.pointsBefore !== record.pointsAfter) count('lists whose points change')
      count('unit point changes', record.points.length)
      if (!unitPointsAddUp(record, before, after, unavailable)) count('MISMATCH: unit point changes do not add up to the list total')
      conversions.push({
        rosterId: row.id as string,
        userId: row.userId as string,
        updatedAt,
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
console.log(`translations: ${pinnedTranslations ? 'pinned' : 'not the pinned file'}`)
console.log(`seconds: ${Math.round((Date.now() - started) / 1000)}`)

if (values.send) {
  // A list or loadout that did not convert cleanly, or a list whose notice would name unit points that do not add up to
  // its total, is not sent half-done.
  const blocking = [...counts.keys()].filter((label) => /^(BREACH|EXCEPTION|MISMATCH|UNLOADED)/.test(label))
  if (blocking.length) throw new Error(`Not sending: ${blocking.join(', ')}`)
  const database = connect(databaseUrl())
  try {
    const totals = await sendRosterConversions(database, conversions)
    console.log(`sent: ${totals.converted} converted, ${totals.skipped} skipped as saved since the copy`)
    const loadouts = await sendLoadoutConversions(database, loadoutConversions)
    console.log(`sent loadouts: ${loadouts.converted} converted, ${loadouts.skipped} skipped as changed since the copy`)
  } finally {
    await database.$client.end({ timeout: 5 })
  }
  console.log(`seconds with sending: ${Math.round((Date.now() - started) / 1000)}`)
}
