import fs from 'node:fs'
import path from 'node:path'
import { parseArgs } from 'node:util'
import { type FrozenPick, frozenPickKey, frozenPickSchema, servedFrozenPick } from '../src/core/frozenPicks'
import type { RosterPick } from '../src/core/roster'
import { type AppDatabase, connect, databaseUrl } from '../src/db/database'
import { rosterFromRow } from '../src/server/rosterPersistence'
import { calculateRosterPrice, savedRosterPriceInput } from '../src/shared/pricing'
import { isVsOnlyEntry } from '../src/shared/vsDataPoints'
import type { FrozenPickLine } from './lib/frozenPickLines'
import { u64 } from './lib/productionRosters'
import { backUpRosters, copyRosters, describeFailure, restoreRosters, rewriteBatches, sendRewrites, sourceKey } from './lib/rosterRewrites'
import { savedPickGate } from './lib/savedPickGate'
import { type Migration, rewriteOf } from './lib/savedPickMigration'
import { savedLists, savedLoadouts } from './lib/vsDataRosterParity'

/**
 * Keeps each saved roster's pick that still reads the BSData catalogue as that catalogue builds it today (`frozen`,
 * `src/core/frozenPicks.ts`), so a pick VS Data can't take over still shows and prices, as one to reselect, once the
 * catalogue goes. Fielded lists, sealed entries and unit loadouts are only counted. `docs/development/catalogue-data.md`
 * says what it keeps, checks, writes and restores.
 *
 *   pnpm exec tsx scripts/freezeSavedPicks.ts [catalogue directory] --copy data-dev/production-lists.ndjson.gz
 *   DATABASE_URL=… pnpm exec tsx scripts/freezeSavedPicks.ts [catalogue directory] --copy … --send [--limit <n>]
 *   DATABASE_URL=… pnpm exec tsx scripts/freezeSavedPicks.ts --restore data-dev/saved-pick-freeze-backup-<time>.ndjson
 */
const { values, positionals } = parseArgs({
  options: {
    copy: { type: 'string' },
    send: { type: 'boolean' },
    limit: { type: 'string' },
    restore: { type: 'string' },
  },
  allowPositionals: true,
})
// Each run writes its own files and backup, so a later run never overwrites the record an earlier send restores from.
const RUN = new Date().toISOString().replaceAll(':', '-')
const FREEZE = `data-dev/saved-pick-freeze-${RUN}.ndjson`
const PICKS = `data-dev/saved-pick-freeze-picks-${RUN}.ndjson`
const BACKUP = `data-dev/saved-pick-freeze-backup-${RUN}.ndjson`
const STOP = 'data-dev/stop-saved-pick-freeze'
const limit = values.limit === undefined ? undefined : Number(values.limit)
if (limit !== undefined && !(Number.isInteger(limit) && limit > 0)) throw new Error('--limit takes a positive whole number')

const stopped = () => (fs.existsSync(STOP) ? `stopped by ${STOP}` : undefined)
/** Runs `use` on `DATABASE_URL`'s database, then closes it. */
async function onDatabase<T>(use: (database: AppDatabase) => Promise<T>) {
  const database = connect(databaseUrl())
  try {
    return await use(database)
  } finally {
    await database.$client.end({ timeout: 5 }).catch(() => {})
  }
}

/** A pick that reads the catalogue: no `vs` of its own, and a datasheet the catalogue, not VS Data alone, defines. */
const readsCatalogue = (pick: RosterPick) => !pick.vs && !isVsOnlyEntry(pick.entryId)
const clipped = (text: string, max: number) => (text.length > max ? `${text.slice(0, max - 1)}…` : text)

/**
 * Backs up every row the run writes, as it is just before, then sends them, stopping before a batch once the stop file
 * exists: an exit code. Nothing is sent unless the backup is written whole.
 */
async function send(rows: readonly Migration[]) {
  const batches = rewriteBatches(rows.map((row) => rewriteOf(row)))
  let backedUp: number
  try {
    backedUp = await onDatabase((database) => backUpRosters(database, batches.flat(), BACKUP))
  } catch (error) {
    console.log(`backup failed: ${describeFailure(error)}; nothing sent`)
    return 1
  }
  console.log(`backup: ${BACKUP}, ${backedUp} rows`)
  return (await sendRewrites(batches, stopped)).failure ? 1 : 0
}

if (values.restore) {
  const file = path.resolve(values.restore)
  process.exitCode = (await onDatabase((database) => restoreRosters(database, file, stopped))).failure ? 1 : 0
} else await freeze()

async function freeze() {
  if (!values.copy) throw new Error('Usage: freezeSavedPicks.ts [catalogue directory] --copy <production copy>')
  const copy = path.resolve(values.copy)
  const started = Date.now()
  const directory = path.resolve(positionals[0] ?? 'catalogue-data')
  const { base, editions, simulatorOf, translations } = savedPickGate(directory)
  const counts = new Map<string, number>()
  const count = (label: string, by = 1) => by && counts.set(label, (counts.get(label) ?? 0) + by)
  const unkept = (picks: readonly RosterPick[]) => picks.filter((pick) => readsCatalogue(pick) && !servedFrozenPick(pick)).length

  for (const list of await savedLists(copy))
    if (list.kind !== 'roster') count(`not written, ${list.kind}: picks reading the catalogue`, unkept(list.picks))
  for (const loadout of await savedLoadouts(copy)) count('not written, loadout: picks reading the catalogue', unkept(loadout.picks))

  const { rosters, sealedSources } = await copyRosters(copy)
  const rows: Migration[] = []
  const lines: FrozenPickLine[] = []
  const capturedAt = Date.now()
  for (const raw of rosters) {
    try {
      const row = { ...raw, createdAt: u64(raw.createdAt), updatedAt: u64(raw.updatedAt) } as unknown as Parameters<typeof rosterFromRow>[0]
      const list = rosterFromRow(row)
      const loaded = editions.catalogueFor(list.catalogueId)
      const reading = list.picks.flatMap((pick, at) => (readsCatalogue(pick) ? [at] : []))
      if (!loaded || !reading.length) continue
      count('picks reading the catalogue', reading.length)
      // Every pick is built afresh, so a record a points update or an edit has left behind today's build is kept anew.
      if (sealedSources.has(sourceKey(row.userId, row.id))) {
        count('left, sealed source: picks', reading.length)
        continue
      }
      const rules = editions.rulesFor(list.catalogueId)
      const price = calculateRosterPrice(savedRosterPriceInput(list), loaded, rules)
      const verdicts = translations(list, reading)
      const kept = new Map<number, FrozenPick>()
      for (const [n, at] of reading.entries()) {
        const pick = list.picks[at]!
        const { outcome, reason } = verdicts[n]!
        const verdict = `${outcome}: ${reason}`
        count(`translation ${outcome}: picks`)
        const unit = price?.units.find((priced) => priced.key === at)
        // A pick the catalogue can't build today has nothing to keep; it already reads as one to replace.
        if (!unit) {
          count('left, not built today: picks')
          continue
        }
        const errors = (price?.errors ?? []).flatMap((error) =>
          ('picks' in error && Array.isArray(error.picks) ? error.picks.includes(at) : error.entryId === pick.entryId)
            ? [clipped(error.message, 500)]
            : [],
        )
        const simulator = await simulatorOf(list, at)
        const record = frozenPickSchema.parse({
          key: frozenPickKey(pick),
          rulesVersion: loaded.edition?.id ?? base,
          capturedAt,
          name: clipped(unit.name, 200),
          points: unit.points,
          models: unit.size.models,
          wargear: unit.wargear.map(({ name, count: held }) => ({ name: clipped(name, 200), count: held })),
          enhancements: unit.enhancements.map((name) => clipped(name, 200)),
          upgrades: unit.upgrades.map((name) => clipped(name, 200)),
          errors: [...new Set(errors)].slice(0, 20),
          combat: simulator === null ? null : JSON.stringify(simulator),
        } satisfies FrozenPick)
        const held = servedFrozenPick(pick)
        if (held && JSON.stringify({ ...held, capturedAt: 0 }) === JSON.stringify({ ...record, capturedAt: 0 })) {
          count('left, already kept as they stand: picks')
          continue
        }
        if (held) count('kept afresh, today’s build differs from the record: picks')
        kept.set(at, record)
        count(`kept${errors.length ? ', read illegal today' : ''}: picks`)
        lines.push({
          rosterId: row.id,
          userId: row.userId,
          rosterName: list.name,
          at,
          name: record.name,
          points: record.points,
          verdict,
        })
      }
      if (!kept.size) continue
      const stored = JSON.parse(row.picks) as Record<string, unknown>[]
      const written = JSON.stringify(stored.map((pick, at) => (kept.has(at) ? { ...pick, frozen: kept.get(at) } : pick)))
      // The written row must read back with each record served, and, while the catalogue still builds it, as it read.
      const reread = rosterFromRow({ ...row, picks: written })
      if ([...kept].some(([at, record]) => JSON.stringify(servedFrozenPick(reread.picks[at]!)) !== JSON.stringify(record)))
        count('MISMATCH: a kept record does not read back')
      const after = calculateRosterPrice(savedRosterPriceInput(reread), loaded, rules)
      if (JSON.stringify([after?.points, after?.errors]) !== JSON.stringify([price?.points, price?.errors]))
        count('MISMATCH: a kept row prices otherwise while the catalogue builds it')
      count('kept: rosters')
      const { id: rosterId, userId, catalogueId, detachmentId, borrowedDetachmentId } = row
      rows.push({
        ...{ rosterId, userId, catalogueId, detachmentId: detachmentId ?? null, borrowedDetachmentId: borrowedDetachmentId ?? null },
        updatedAt: row.updatedAt,
        stored: row.picks,
        migrated: written,
      })
    } catch (error) {
      count(`EXCEPTION: a roster did not read (${error instanceof Error ? error.constructor.name : typeof error})`)
    }
  }

  fs.mkdirSync('data-dev', { recursive: true })
  // Both name players' lists, so they stay in `data-dev`.
  fs.writeFileSync(FREEZE, rows.map((row) => `${JSON.stringify(row)}\n`).join(''), { mode: 0o600, flag: 'wx' })
  fs.writeFileSync(PICKS, lines.map((line) => `${JSON.stringify(line)}\n`).join(''), { mode: 0o600, flag: 'wx' })
  console.log(`freeze file: ${FREEZE}`)
  console.log(`pick file: ${PICKS}`)
  for (const [label, value] of [...counts].toSorted(([a], [b]) => a.localeCompare(b))) console.log(`${label}: ${value}`)
  console.log(`seconds: ${Math.round((Date.now() - started) / 1000)}`)
  const failures = [...counts.keys()].filter((label) => /^(MISMATCH|EXCEPTION)/.test(label))
  if (failures.length) {
    console.log(`gate failed: ${failures.join(', ')}${values.send ? '; nothing sent' : ''}`)
    process.exitCode = 1
  } else if (values.send) process.exitCode = await send(rows.slice(0, limit))
}
