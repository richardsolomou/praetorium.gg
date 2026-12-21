import fs from 'node:fs'
import path from 'node:path'
import { parseArgs } from 'node:util'
import { type AppDatabase, connect, databaseUrl } from '../src/db/database'
import { catalogueEditionLoaders, EVERY_VERSION } from '../src/server/catalogueEditions'
import { catalogueRevision } from '../src/server/catalogueIndex'
import { catalogueLock } from '../src/server/catalogueSnapshot'
import { battlePicksPin, loadedBattlePicks } from '../src/server/savedPicks'
import { vsDataUnitsOf } from '../src/server/servedVsData'
import { vsDataSummariesSteps } from '../src/server/vsDataSummaries'
import { completeSteps } from '../src/shared/steps'
import {
  type BackfillRows,
  type PlannedArmy,
  planBackfill,
  readCopyRows,
  readDatabaseRows,
  rereadFreezes,
  restoreFreezes,
  sendFreezes,
} from './lib/combatFreezeBackfill'
import { loadSnapshot } from './lib/catalogueSnapshotLoad'
import { describeFailure } from './lib/rosterRewrites'

/**
 * Freezes what the simulator reads today of each army a battle fielded without a freeze, whose freeze cache row is missing
 * or refused, into that cache (`battle_combat_freezes`), so it reads the same once the catalogue it reads from is gone. It
 * adds nothing to a battle's log. `docs/development/battles.md` says what it freezes and checks.
 *
 * A dry run, the default, reads a production copy (`--copy`, from `fetchProductionCopy.ts`) or `DATABASE_URL` read-only,
 * and prints each army it would freeze by digest. `--send` plans from `DATABASE_URL` itself, then writes batch by batch
 * until the kill switch file exists, backing up each row right before it writes it; `--limit 1` sends one army first.
 * `--keys` keeps only the armies a file names, one key or digest a line. `--restore` puts a backup's rows back. It exits 0
 * only when it checked every army and none is left on the catalogue, a pending one included, so a clean exit is what the
 * catalogue cut waits for: a dry run that finds any, a `--limit` that holds some back and any `--keys` run exit 1.
 *
 * It plans each army from the picks its battle serves, with the pinned battle translations (`servedBattleLog`), which it
 * reads from `DATA_DIR` (`battle-picks/<sha256>.json`) or the private bucket as the server does, and refuses to plan
 * without them while one is pinned. `--without-battle-translations` plans from the stored picks, for a database whose battles
 * no published translation names, such as a test or local stack's; a production run never takes it.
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
    'without-battle-translations': { type: 'boolean' },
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
  // Every rules version an army asks for stays loaded for the whole run.
  const editions = catalogueEditionLoaders(
    directory,
    () => catalogue,
    () => rules,
    null,
    EVERY_VERSION,
  )
  const revision = catalogue.index.revision
  console.log(
    `catalogue directory ${directory}: revision ${revision}, ${revision === catalogueRevision(catalogueLock.revisions) ? "this checkout's pin" : "not this checkout's pin"}`,
  )
  const summaries = completeSteps(vsDataSummariesSteps(directory, rules?.ruleDocuments ?? []))
  const battleArmies = values['without-battle-translations'] ? null : await loadedBattlePicks()
  console.log(
    values['without-battle-translations']
      ? 'battle translations: left out by --without-battle-translations'
      : battlePicksPin
        ? `battle translations ${battlePicksPin.sha256}: loaded`
        : 'battle translations: none pinned',
  )
  const rows: BackfillRows = values.copy ? await readCopyRows(path.resolve(values.copy)) : await onDatabase(readDatabaseRows)
  const sources = {
    battleArmies,
    catalogueFor: editions.catalogueFor,
    rulesFor: editions.rulesFor,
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
  const plan = planBackfill(rows, sources, keys)

  fs.mkdirSync('data-dev', { recursive: true })
  const lines = plan.map(({ key, digest, catalogueId, units, prior, covered, outcome, bytes }) => ({
    key,
    digest,
    catalogueId,
    units,
    prior,
    covered,
    outcome,
    bytes,
  }))
  fs.writeFileSync(PLAN, lines.map((line) => `${JSON.stringify(line)}\n`).join(''), { mode: 0o600, flag: 'wx' })
  console.log(`plan file: ${PLAN}`)
  for (const { digest, catalogueId, units, prior, covered, outcome, bytes } of plan)
    console.log(
      `army ${digest}: ${catalogueId}, ${units} units${covered ? ', translated' : ''}, cache row ${prior}: ${outcome}${outcome === 'freeze' ? `, ${bytes} bytes` : ''}`,
    )
  const counts = new Map<string, number>()
  for (const { outcome } of plan) counts.set(outcome, (counts.get(outcome) ?? 0) + 1)
  for (const [outcome, count] of [...counts].toSorted(([left], [right]) => left.localeCompare(right))) console.log(`${outcome}: ${count}`)
  const covered = plan.filter((army) => army.covered)
  console.log(`covered by the battle translations: ${covered.length}; held: ${covered.filter((army) => army.outcome !== 'freeze').length}`)
  console.log(`armies: ${plan.length}; seconds: ${Math.round((Date.now() - started) / 1000)}`)
  const failures = plan.filter((army) => army.outcome.startsWith('exception'))
  if (failures.length) {
    console.log(`gate failed: ${failures.length} armies did not plan${values.send ? '; nothing sent' : ''}`)
    process.exitCode = 1
    return
  }
  const freezable = plan.filter((army) => army.outcome === 'freeze')
  const sending = values.send ? freezable.slice(0, limit) : []
  const sendFailed = sending.length ? await send(sending) : 0
  // Every army found and not sent by this run still reads the catalogue, which the cut takes away, so only a run that
  // leaves none, checked against every army, exits clean: a dry run that finds any, `--limit` and `--keys` never do.
  const left = plan.length - sending.length
  if (left)
    console.log(
      `left on the catalogue: ${left} of ${plan.length} armies found, ${plan.length - freezable.length} not freezable and ${freezable.length - sending.length} not sent by this run; the catalogue cut must wait for them`,
    )
  // A pending row is the background freeze's to write, never the backfill's, but until it does its army reads the
  // catalogue too, so it holds the cut as well.
  const pending = rows.freezes.filter((row) => row.status === 'pending').length
  if (pending) console.log(`pending: ${pending} armies still wait on the background freeze, so the catalogue cut must wait for them`)
  if (keys) console.log('narrowed by --keys: armies outside the list were not checked, so this run cannot clear the cut')
  process.exitCode = left || pending || sendFailed || keys ? 1 : 0
}

/** Sends `armies`, then reads each back; 1 unless every one is stored and reads as planned. */
async function send(armies: PlannedArmy[]) {
  return onDatabase(async (database) => {
    console.log(`backup: ${BACKUP}`)
    const { failure } = await sendFreezes(database, armies, { stop: stopped, backup: BACKUP })
    try {
      const reread = await rereadFreezes(database, armies)
      console.log(
        `reread after the send: ${reread.matched} read as before, ${reread.mismatched} read otherwise, ${reread.missing} not stored`,
      )
      return failure || reread.mismatched || reread.missing ? 1 : 0
    } catch (error) {
      console.log(`reread failed: ${describeFailure(error)}`)
      return 1
    }
  })
}
