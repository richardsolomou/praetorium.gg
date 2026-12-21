import { hash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { parseArgs } from 'node:util'
import { catalogueEditionId } from '../src/core/catalogueEdition'
import type { RosterPick, VsPick } from '../src/core/roster'
import { savedPicksPinSchema, savedPickTranslations, translatesSavedAt, withVsPicks } from '../src/core/savedPicks'
import { vsPickIn } from '../src/core/vsPickUpgrade'
import { type AppDatabase, connect, databaseUrl } from '../src/db/database'
import { rosterFromRow } from '../src/server/rosterPersistence'
import rawPin from '../src/shared/savedPicks.pin.json' with { type: 'json' }
import { vsDefinitionsOf } from '../src/shared/vsDataBuild'
import { u64 } from './lib/productionRosters'
import { backUpRosters, copyRosters, describeFailure, restoreRosters, rewriteBatches, sendRewrites, sourceKey } from './lib/rosterRewrites'
import { savedPickGate } from './lib/savedPickGate'
import { acceptsOf, type Migration, migratedPicks, rewriteOf, settle, shown } from './lib/savedPickMigration'
import { copiedAtOf, savedLists, savedLoadouts } from './lib/vsDataRosterParity'

/**
 * Gives each saved roster's catalogue pick of a unit VS Data enrols its `vs`, where the list then reads the same in points,
 * legality, the simulator and the roster sheet, so it reads as a VS pick before BSData goes. Fielded lists, sealed entries
 * and unit loadouts are only counted. `docs/development/catalogue-data.md` says what it compares, writes and restores.
 *
 *   pnpm exec tsx scripts/migrateSavedPicks.ts [catalogue directory] --copy data-dev/production-lists.ndjson.gz [--translations <file>] [--accept <check or field>]...
 *   DATABASE_URL=… pnpm exec tsx scripts/migrateSavedPicks.ts [catalogue directory] --copy … --translations … --send [--limit <n>]
 *   DATABASE_URL=… pnpm exec tsx scripts/migrateSavedPicks.ts --restore data-dev/saved-pick-backup-<time>.ndjson
 */
const { values, positionals } = parseArgs({
  options: {
    copy: { type: 'string' },
    translations: { type: 'string' },
    accept: { type: 'string', multiple: true },
    send: { type: 'boolean' },
    limit: { type: 'string' },
    restore: { type: 'string' },
  },
  allowPositionals: true,
})
// Each run writes its own migration file and backup, so a later run never overwrites the record an earlier send restores from.
const RUN = new Date().toISOString().replaceAll(':', '-')
const MIGRATION = `data-dev/saved-pick-migration-${RUN}.ndjson`
const BACKUP = `data-dev/saved-pick-backup-${RUN}.ndjson`
const STOP = 'data-dev/stop-saved-pick-migration'
const accepts = acceptsOf(values.accept ?? [])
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
/**
 * Backs up every row the migrations write, as it is just before, then sends them, stopping before a batch once the stop
 * file exists: an exit code. Nothing is sent unless the backup is written whole.
 */
async function send(migrations: readonly Migration[]) {
  const batches = rewriteBatches(migrations.map((row) => rewriteOf(row)))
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
} else await migrate()

async function migrate() {
  if (!values.copy) throw new Error('Usage: migrateSavedPicks.ts [catalogue directory] --copy <production copy> [--translations <file>]')
  const copy = path.resolve(values.copy)
  const pin = savedPicksPinSchema.parse(rawPin)
  const bytes = values.translations ? fs.readFileSync(path.resolve(values.translations)) : null
  const pinned = Boolean(bytes && hash('sha256', bytes) === pin.sha256)
  // A send keeps what owners are served, so it takes the pinned translations alone.
  if (values.send && !pinned) throw new Error('Sending takes only the pinned saved-pick translations (--translations)')
  const servedOf = bytes ? savedPickTranslations(JSON.parse(bytes.toString('utf8'))) : null
  const started = Date.now()
  const directory = path.resolve(positionals[0] ?? 'catalogue-data')
  const copiedAt = await copiedAtOf(copy)
  const { editions, enrolled, readOf, translations, withVs: withPicksVs } = savedPickGate(directory)
  const counts = new Map<string, number>()
  const count = (label: string, by = 1) => by && counts.set(label, (counts.get(label) ?? 0) + by)
  const gaps = new Map<string, number>()
  const gap = (name: string, cause: string) => gaps.set(`${name}: ${cause}`, (gaps.get(`${name}: ${cause}`) ?? 0) + 1)
  const examples = new Map<string, unknown>()
  const unmigrated = (catalogueId: string, picks: readonly RosterPick[]) =>
    picks.filter((pick) => !pick.vs && enrolled(catalogueId, pick)).length

  for (const list of await savedLists(copy))
    if (list.kind !== 'roster')
      count(`not written, ${list.kind}: catalogue picks of enrolled units`, unmigrated(list.catalogueId, list.picks))
  for (const loadout of await savedLoadouts(copy))
    count('not written, loadout: catalogue picks of enrolled units', unmigrated(loadout.catalogueId, loadout.picks))

  const { rosters, sealedSources } = await copyRosters(copy)
  const migrations: Migration[] = []
  for (const raw of rosters) {
    try {
      const row = { ...raw, createdAt: u64(raw.createdAt), updatedAt: u64(raw.updatedAt) } as unknown as Parameters<typeof rosterFromRow>[0]
      const list = rosterFromRow(row)
      const loaded = editions.catalogueFor(list.catalogueId)
      const candidates = list.picks.flatMap((pick, at) => (!pick.vs && enrolled(list.catalogueId, pick) ? [at] : []))
      if (!loaded || !candidates.length) continue
      count('catalogue picks of enrolled units', candidates.length)
      if (sealedSources.has(sourceKey(row.userId, row.id))) {
        count('left, sealed source: picks', candidates.length)
        continue
      }
      const nameOf = (at: number) => loaded.index.definitions.get(list.picks[at]!.entryId)?.name ?? list.picks[at]!.entryId
      const served =
        servedOf && translatesSavedAt(pin.copiedAt, row.updatedAt)
          ? withVsPicks(list, catalogueEditionId(list.catalogueId) ?? pin.rulesVersion, servedOf).picks
          : null
      const fresh = translations(list, candidates)
      const current = vsDefinitionsOf(loaded)
      const found = new Map<number, VsPick>()
      for (const [n, at] of candidates.entries()) {
        const vs = served?.[at]?.vs ?? fresh[n]!.vs
        if (served?.[at]?.vs)
          count(`served translation${JSON.stringify(shown(fresh[n]!.vs)) === JSON.stringify(shown(vs)) ? '' : ', fresh one differs'}`)
        // The list's own rules version must keep the `vs`, else the pick reads as its catalogue choices regardless.
        const left = !vs
          ? `${fresh[n]!.outcome}: ${fresh[n]!.reason}`
          : current && !vsPickIn(current, enrolled(list.catalogueId, list.picks[at]!)!, vs) && 'not read in the list'
        if (!left) found.set(at, vs!)
        else {
          gap(nameOf(at), left)
          count(`left, ${vs ? left : fresh[n]!.outcome}: picks`)
        }
      }
      const withVs = (vs: ReadonlyMap<number, VsPick>) => withPicksVs(list, vs)
      const before = await readOf(list)
      const { found: kept, after, dropped, accepted, examples: firsts } = await settle(before, found, (vs) => readOf(withVs(vs)), accepts)
      for (const [cause, { at, ...example }] of firsts) if (!examples.has(cause)) examples.set(cause, { name: nameOf(at), ...example })
      for (const [at, cause] of dropped) {
        gap(nameOf(at), `changes ${cause}`)
        count(`left, changes ${cause.replace(/ \(.*/, '')}: picks`)
      }
      if (!kept.size) continue
      // An accepted change can move a pick left on its catalogue choices too, as a migrated leader's rules reach its unit.
      for (const [at, causes] of accepted)
        for (const cause of causes) count(`${kept.has(at) ? 'migrated' : 'kept'} with an accepted change, ${cause}: picks`)
      count('migrated: picks', kept.size)
      count(
        'migrated whose ability words change: picks',
        [...kept.keys()].filter((at) => after.picks[at]!.words !== before.picks[at]!.words).length,
      )
      count(
        'migrated whose printed target changes, their phase defences alike: picks',
        [...kept.keys()].filter((at) => after.picks[at]!.printedTarget !== before.picks[at]!.printedTarget).length,
      )
      count('migrated: rosters')
      const migrated = migratedPicks(row.picks, kept)
      const reread = rosterFromRow({ ...row, picks: migrated })
      if (JSON.stringify(reread.picks) !== JSON.stringify(withVs(kept).picks)) count('MISMATCH: a migrated row reads otherwise')
      const { id: rosterId, userId, catalogueId, detachmentId, borrowedDetachmentId } = row
      migrations.push({
        ...{ rosterId, userId, catalogueId, detachmentId: detachmentId ?? null, borrowedDetachmentId: borrowedDetachmentId ?? null },
        updatedAt: row.updatedAt,
        stored: row.picks,
        migrated,
      })
    } catch (error) {
      count(`EXCEPTION: a roster did not read (${error instanceof Error ? error.constructor.name : typeof error})`)
    }
  }

  fs.mkdirSync('data-dev', { recursive: true })
  fs.writeFileSync(MIGRATION, migrations.map((row) => `${JSON.stringify(row)}\n`).join(''), { mode: 0o600, flag: 'wx' })
  console.log(`migration file: ${MIGRATION}`)
  const byCount = [...gaps].toSorted(([a, m], [b, n]) => n - m || a.localeCompare(b))
  const report = { gaps: Object.fromEntries(byCount), examples: Object.fromEntries(examples) }
  fs.writeFileSync('data-dev/saved-pick-migration-gaps.json', `${JSON.stringify(report, null, 2)}\n`, { mode: 0o600 })
  for (const [label, value] of [...counts].toSorted(([a], [b]) => a.localeCompare(b))) console.log(`${label}: ${value}`)
  console.log(`translations: ${pinned ? 'pinned' : bytes ? 'not the pinned file' : 'none, fresh only'}`)
  console.log(`copy taken ${copiedAt <= pin.copiedAt ? 'before' : 'after'} the pinned translations' copy`)
  console.log(`seconds: ${Math.round((Date.now() - started) / 1000)}`)
  const failures = [...counts.keys()].filter((label) => /^(MISMATCH|EXCEPTION)/.test(label))
  if (failures.length) {
    console.log(`gate failed: ${failures.join(', ')}${values.send ? '; nothing sent' : ''}`)
    process.exitCode = 1
  } else if (values.send) process.exitCode = await send(migrations.slice(0, limit))
}
