import { mkdir, readFile, realpath, stat, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { runningLocalDevPreview } from './localDevPreview'
import { fetchProductionRostersOverSsh } from './lib/productionRosterSsh'
import {
  auditProductionRosters,
  compareRosterAudits,
  MAX_ROSTER_SNAPSHOT_BYTES,
  productionRosterSnapshotSchema,
  rosterAuditBaselineSchema,
} from './lib/productionRosters'
import { isEntryPoint } from './lib/entryPoint.ts'
import { snapshotEditions } from './lib/snapshotEditions'
import { requiredEnv } from './lib/requiredEnv'
import { replaceFile } from '../src/server/replaceFile'

const defaultSnapshot = 'data-dev/production-rosters.json'

async function writePrivateJson(file: string, value: unknown) {
  await mkdir(path.dirname(file), { recursive: true })
  await replaceFile(file, (temporary) => writeFile(temporary, JSON.stringify(value, null, 2) + '\n', { flag: 'wx', mode: 0o600 }))
}

async function readSnapshot(file: string) {
  if ((await stat(file)).size > MAX_ROSTER_SNAPSHOT_BYTES) throw new Error('Roster snapshot exceeds 64 MiB')
  return productionRosterSnapshotSchema.parse(JSON.parse(await readFile(file, 'utf8')))
}

async function productionRostersMain(args: string[]) {
  const [command, snapshotFile = defaultSnapshot, catalogueDir, baselineFile] = args
  if (!['fetch', 'audit'].includes(command ?? '') || args.length > (command === 'audit' ? 4 : 2)) {
    throw new Error(
      'Usage: productionRosters.ts fetch [snapshot.json] | audit [snapshot.json] [catalogue-directory] [baseline-report.json]',
    )
  }
  if (command === 'fetch') {
    const snapshot = await fetchProductionRostersOverSsh(requiredEnv('PRODUCTION_SSH_HOST'), requiredEnv('PRODUCTION_WEB_SERVICE'))
    await writePrivateJson(snapshotFile, snapshot)
    console.log(`Fetched ${snapshot.rosters.length} production rosters to ${snapshotFile}`)
    return
  }
  const snapshot = await readSnapshot(snapshotFile)
  const worktree = await realpath(process.cwd())
  const preview = await runningLocalDevPreview(worktree)
  const directory = path.resolve(catalogueDir ?? preview?.catalogueDir ?? process.env.CATALOGUE_DIR ?? 'catalogue-data')
  const editions = snapshotEditions(directory)
  const results = auditProductionRosters(snapshot, editions.catalogueFor, editions.rulesFor)
  if (baselineFile && (await stat(baselineFile)).size > MAX_ROSTER_SNAPSHOT_BYTES) throw new Error('Baseline report exceeds 64 MiB')
  const baseline = baselineFile ? rosterAuditBaselineSchema.parse(JSON.parse(await readFile(baselineFile, 'utf8'))) : undefined
  if (baseline && (baseline.fetchedAt !== snapshot.fetchedAt || JSON.stringify(baseline.source) !== JSON.stringify(snapshot.source)))
    throw new Error('Baseline must use the same production snapshot')
  const comparisons = compareRosterAudits(results, baseline?.results)
  const report = results.map((result, index) => ({ ...result, ...comparisons[index] }))
  const file = `${snapshotFile.replace(/\.json$/, '')}.audit.json`
  await writePrivateJson(file, { fetchedAt: snapshot.fetchedAt, source: snapshot.source, results: report })
  const affected = results.filter(
    (result) => !result.available || result.unavailable.length || result.unavailableDetachments.length || result.modelCountChanges.length,
  ).length
  const regressions = comparisons.filter((result) => result.regressed).length
  const illegal = results.filter(
    (result) => (result.points !== null && result.points > result.limit) || result.errors.length || result.detachmentError,
  ).length
  console.log(
    `${results.length} rosters checked; ${affected} have unavailable data; ${illegal} have points or legality problems; ${results.filter((result) => result.migrated).length} migrated. Report: ${file}`,
  )
  if (baseline) console.log(`${regressions} rosters regressed against the baseline report`)
  if (regressions) process.exitCode = 1
}

if (isEntryPoint(import.meta.url)) await productionRostersMain(process.argv.slice(2))
