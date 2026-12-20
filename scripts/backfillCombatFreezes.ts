import fs from 'node:fs'
import path from 'node:path'
import { parseArgs } from 'node:util'
import { type AppDatabase, connect, databaseUrl } from '../src/db/database'
import { catalogueEditionLoaders } from '../src/server/catalogueEditions'
import { catalogueRevision } from '../src/server/catalogueIndex'
import { catalogueLock } from '../src/server/catalogueSnapshot'
import { vsDataUnitsOf } from '../src/server/servedVsData'
import { vsDataSummariesSteps } from '../src/server/vsDataSummaries'
import { completeSteps } from '../src/shared/steps'
import {
  backUpFreezes,
  type BackfillRows,
  planBackfill,
  readCopyRows,
  readDatabaseRows,
  rereadFreezes,
  restoreFreezes,
  sendFreezes,
} from './lib/combatFreezeBackfill'
import { loadSnapshot } from './lib/catalogueSnapshotLoad'

/**
 * Freezes what the simulator reads today of each army a battle fielded without a freeze, whose freeze cache row is missing
 * or refused, into that cache (`battle_combat_freezes`), so it reads the same once the catalogue it reads from is gone. It
 * adds nothing to a battle's log. `docs/development/battles.md` says what it freezes and checks.
 *
 * A dry run, the default, reads a production copy (`--copy`, from `fetchProductionCopy.ts`) or `DATABASE_URL` read-only,
 * and prints each army it would freeze by digest. `--send` plans from `DATABASE_URL` itself, backs up every row it would
 * write, then writes batch by batch until the kill switch file exists; `--limit 1` sends one army first. `--keys` keeps
 * only the armies a file names, one key or digest a line. `--restore` puts a backup's rows back.
 *
 *   pnpm exec tsx scripts/backfillCombatFreezes.ts [catalogue directory] --copy data-dev/production-lists.ndjson.gz [--keys <file>]
 *   DATABASE_URL=… pnpm exec tsx scripts/backfillCombatFreezes.ts [catalogue directory] --send [--limit 1] [--keys <file>]
 *   DATABASE_URL=… pnpm exec tsx scripts/backfillCombatFreezes.ts --restore data-dev/combat-freeze-backup-<time>.ndjson
 */
const { values, positionals } = parseArgs({
  options: {
    copy: { type: 'string' },
    keys: { type: 'string' },
    send: { type: 'boolean' },
    limit: { type: 'string' },
    restore: { type: 'string' },
  },
  allowPositionals: true,
})
// Each run writes its own plan and backup, so a later run never overwrites the record an earlier send restores from.
const RUN = new Date().toISOString().replaceAll(':', '-')
const PLAN = `data-dev/combat-freeze-plan-${RUN}.ndjson`
const BACKUP = `data-dev/combat-freeze-backup-${RUN}.ndjson`
const STOP = 'data-dev/stop-combat-freeze-backfill'
const limit = values.limit === undefined ? undefined : Number(values.limit)
if (limit !== undefined && !(Number.isInteger(limit) && limit > 0)) throw new Error('--limit takes a positive whole number')
if (values.send && values.copy) throw new Error('--send plans from the database it writes, never a copy')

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

if (values.restore) {
  const file = path.resolve(values.restore)
  process.exitCode = (await onDatabase((database) => restoreFreezes(database, file, stopped))).failure ? 1 : 0
} else await backfill()

async function backfill() {
  const started = Date.now()
  const directory = path.resolve(positionals[0] ?? 'catalogue-data')
  // The loaders alone, not the app, whose start sends reminders and notices from whatever database it is pointed at.
  const { catalogue, rules } = loadSnapshot(directory)
  const editions = catalogueEditionLoaders(
    directory,
    () => catalogue,
    () => rules,
  )
  const revision = catalogue.index.revision
  console.log(
    `catalogue directory ${directory}: revision ${revision}, ${revision === catalogueRevision(catalogueLock.revisions) ? "this checkout's pin" : "not this checkout's pin"}`,
  )
  const summaries = completeSteps(vsDataSummariesSteps(directory, rules?.ruleDocuments ?? []))
  // Every rules version the armies ask for is loaded once, before the plan reads it.
  const rows: BackfillRows = values.copy ? await readCopyRows(path.resolve(values.copy)) : await onDatabase(readDatabaseRows)
  const loaded = new Map<string, Awaited<ReturnType<typeof editions.forRequest>>>()
  const load = async (catalogueId: string) => {
    if (!loaded.has(catalogueId)) loaded.set(catalogueId, await editions.forRequest(catalogueId))
    return loaded.get(catalogueId)!
  }
  const sources = {
    catalogueFor: (catalogueId: string) => loaded.get(catalogueId)?.catalogue,
    rulesFor: (catalogueId: string) => loaded.get(catalogueId)?.rules,
    unitsFor: (catalogueId: string) => vsDataUnitsOf(summaries, catalogueId),
  }
  const keys = values.keys
    ? new Set(
        fs
          .readFileSync(path.resolve(values.keys), 'utf8')
          .split('\n')
          .map((line) => line.trim())
          .filter(Boolean),
      )
    : undefined
  // A first pass with nothing loaded names the rules versions the armies ask for.
  for (const army of planBackfill(rows, { ...sources, catalogueFor: () => null }, keys)) await load(army.catalogueId)
  const plan = planBackfill(rows, sources, keys)

  fs.mkdirSync('data-dev', { recursive: true })
  const lines = plan.map(({ key, digest, catalogueId, units, prior, outcome, bytes }) => ({
    key,
    digest,
    catalogueId,
    units,
    prior,
    outcome,
    bytes,
  }))
  fs.writeFileSync(PLAN, lines.map((line) => `${JSON.stringify(line)}\n`).join(''), { mode: 0o600, flag: 'wx' })
  console.log(`plan file: ${PLAN}`)
  for (const { digest, catalogueId, units, prior, outcome, bytes } of plan)
    console.log(
      `army ${digest}: ${catalogueId}, ${units} units, cache row ${prior}: ${outcome}${outcome === 'freeze' ? `, ${bytes} bytes` : ''}`,
    )
  const counts = new Map<string, number>()
  for (const { outcome } of plan) counts.set(outcome, (counts.get(outcome) ?? 0) + 1)
  for (const [outcome, count] of [...counts].toSorted(([left], [right]) => left.localeCompare(right))) console.log(`${outcome}: ${count}`)
  console.log(`armies: ${plan.length}; seconds: ${Math.round((Date.now() - started) / 1000)}`)
  const failures = plan.filter((army) => army.outcome.startsWith('exception'))
  if (failures.length) {
    console.log(`gate failed: ${failures.length} armies did not plan${values.send ? '; nothing sent' : ''}`)
    process.exitCode = 1
    return
  }
  if (!values.send) return
  const sending = plan.filter((army) => army.outcome === 'freeze').slice(0, limit)
  process.exitCode = await onDatabase(async (database) => {
    try {
      console.log(`backup: ${BACKUP}, ${await backUpFreezes(database, sending, BACKUP)} rows`)
    } catch (error) {
      console.log(`backup failed: ${error instanceof Error ? error.constructor.name : typeof error}; nothing sent`)
      return 1
    }
    const { failure } = await sendFreezes(database, sending, { stop: stopped })
    const reread = await rereadFreezes(database, sending)
    console.log(
      `reread after the send: ${reread.matched} read as before, ${reread.mismatched} read otherwise, ${reread.missing} not stored`,
    )
    return failure || reread.mismatched ? 1 : 0
  })
}
