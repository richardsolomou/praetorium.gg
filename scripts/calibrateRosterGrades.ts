/**
 * Rebuilds `src/core/rosterGradeCalibration.ts`, the percentiles roster grades place a list among, from the
 * tournament lists `scripts/importCorpus.ts` fetches, and says when the committed table is too old.
 *
 *   pnpm exec tsx scripts/importCorpus.ts fetch
 *   pnpm exec tsx scripts/calibrateRosterGrades.ts build --since 2026-06-20 --until 2026-11-08 [--source lexmechanic ...] [--live] [--out file] [directory]
 *   pnpm exec tsx scripts/calibrateRosterGrades.ts check [--max-age 90]
 *
 * It reads every source's cache unless `--source` or a directory names fewer, since no one source has enough lists
 * to give most factions a peer group. Only 2,000-point lists from events in the window that import cleanly count.
 * Each is measured as the server measures a saved roster, and the other battle sizes are drawn from its measured
 * units with a seed from its list id, so the same corpus, window and catalogue rebuild the same table. `--live`
 * measures against the catalogue a release would serve, as `importCorpus.ts` does. It reads everything from the
 * snapshot, so it needs no database.
 *
 * `check` fails when the window ended more than `--max-age` days ago, or when a faction the snapshot serves had its
 * points changed after the window's last day, by the snapshot's `changes/history.json`, which only a published snapshot
 * (`just catalogue-sync`) carries.
 */
import fs from 'node:fs'
import path from 'node:path'
import { parseArgs } from 'node:util'
import type { PriceInput } from '../src/contracts/schemas'
import { resolveCombatRequest, type CombatRequest } from '../src/core/combatMatchup'
import { currentCatalogueIn, factionPointsChanges, type FactionPointsChange } from '../src/core/catalogueHistory'
import { CALIBRATED } from '../src/core/rosterGradeCalibration'
import { gradedTargets, REFERENCE_ATTACKERS } from '../src/core/rosterGrades'
import { calibrate, calibrationLists, CALIBRATED_SIZES, MIN_PEERS } from '../src/core/rosterGradeCalibrator'
import { readCatalogueComposition } from '../src/server/catalogueComposition'
import { CATALOGUE_HISTORY_FILE, loadCatalogueHistory } from '../src/server/catalogueHistory'
import { namedCombatant } from '../src/server/combatTools'
import { CombatAnswerCache } from '../src/shared/combatAnswerCache'
import { gradeReferences, measureRosterUnits, referenceUnit } from '../src/shared/rosterGradeMeasures'
import { errorText } from './lib/errorText'
import { importCorpusLists, liveCorpusCatalogue } from './lib/importCorpusLists'
import { CORPUS_ROOT, SOURCES } from './lib/importCorpusSources'
import { CALIBRATION_FILE, calibrationSource } from './lib/rosterGradeCalibrationSource'
import { snapshotCombatSource } from './lib/snapshotCombatSource'

const DAY = 24 * 60 * 60 * 1000

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    since: { type: 'string' },
    until: { type: 'string' },
    source: { type: 'string', multiple: true },
    live: { type: 'boolean' },
    'max-age': { type: 'string' },
    out: { type: 'string' },
  },
})
const [command, target] = positionals

if (command === 'build') {
  const { since, until } = values
  if (!since || !until || !/^\d{4}-\d{2}-\d{2}$/.test(since) || !/^\d{4}-\d{2}-\d{2}$/.test(until))
    throw new Error('Pass the window of event dates as --since YYYY-MM-DD --until YYYY-MM-DD')
  await build(target ? [target] : (values.source ?? SOURCES).map((source) => path.join(CORPUS_ROOT, source)), since, until)
} else if (command === 'check') {
  const maxAge = Number(values['max-age'] ?? 90)
  if (!Number.isFinite(maxAge)) throw new Error('Pass --max-age as a number of days')
  const age = Math.floor((Date.now() - Date.parse(CALIBRATED.until)) / DAY)
  if (age > maxAge) {
    console.error(
      `Roster grades are calibrated against events up to ${CALIBRATED.until}, ${age} days ago. Fetch the corpus and run build with a newer window.`,
    )
    process.exitCode = 1
  } else console.log(`Roster grades are calibrated against events up to ${CALIBRATED.until}, ${age} days ago.`)
  const repriced = pointsChanged(catalogueDirectory(), { from: dayEnd(CALIBRATED.until) })
  if (!repriced) {
    console.error(
      `${catalogueDirectory()} holds no valid ${CATALOGUE_HISTORY_FILE}, so points changes after the window can't be checked; only a published snapshot (just catalogue-sync) carries one.`,
    )
    process.exitCode = 1
  } else if (repriced.factions.length || repriced.incomplete.length) {
    if (repriced.factions.length)
      console.error(
        `Points changed after the calibration window in these books, which a rebuild covers whichever armies take their units: ${described(repriced.factions)}. Fetch the corpus and run build with a newer window.`,
      )
    if (repriced.incomplete.length)
      console.error(`Updates after the window left changes out, so a repricing may be missing: ${repriced.incomplete.map(day).join(', ')}.`)
    if (repriced.ownPoints.length)
      console.error(
        `A rebuild measures lists against the plain books, so these default rules versions' own points stay out of it: ${repriced.ownPoints.join(', ')}.`,
      )
    process.exitCode = 1
  }
} else throw new Error('Usage: calibrateRosterGrades.ts build --since YYYY-MM-DD --until YYYY-MM-DD [directory] | check')

/** The start of the day after `date`, as a time: a window's end, and where `check` starts reading. */
function dayEnd(date: string) {
  return Date.parse(date) + DAY
}

/** The catalogue directory, with its symlink resolved once, so a sync switching it mid-run can't mix two snapshots. */
function catalogueDirectory() {
  const directory = path.resolve(process.env.CATALOGUE_DIR ?? 'catalogue-data')
  return fs.existsSync(directory) ? fs.realpathSync(directory) : directory
}

/**
 * Each faction the snapshot serves now whose points changed in the span, by its history, or null when it holds none
 * that validates.
 */
function pointsChanged(directory: string, span: { from: number; to?: number }) {
  const history = loadCatalogueHistory(directory)
  if (!history) return null
  const defaults = (readCatalogueComposition(directory)?.editions ?? []).filter((entry) => entry.edition.default)
  const current = currentCatalogueIn(defaults.map((entry) => entry.edition))
  // A default rules version that doesn't alias the base has points of its own, which the build doesn't measure.
  const ownPoints = defaults.filter((entry) => !entry.base).map((entry) => entry.edition.name)
  return { ...factionPointsChanges(history, { ...span, current }), ownPoints }
}

function day(time: number) {
  return new Date(time).toISOString().slice(0, 10)
}

function described(changes: readonly FactionPointsChange[]) {
  return changes.map(({ faction, recordedAt }) => `${faction} (${day(recordedAt)})`).join(', ')
}

async function build(corpusDirectories: readonly string[], since: string, until: string) {
  const pinned = catalogueDirectory()
  const directory = values.live ? await liveCorpusCatalogue(pinned) : pinned
  const { catalogue, rules, lists } = importCorpusLists(corpusDirectories, { since, until }, directory)
  // The reference units read the snapshot this script loaded, not a running server's.
  delete process.env.CATALOGUE_LIVE_DIR
  process.env.CATALOGUE_DIR = directory
  process.env.CATALOGUE_SNAPSHOT_ID ??= catalogue.index.revision
  const { catalogues, corpus } = snapshotCombatSource(directory, catalogue, rules)
  const references = await gradeReferences(2000, (_, unit) =>
    referenceUnit(unit, (faction, name, models) => namedCombatant(faction, name, models, { corpus, catalogues })),
  )
  console.log(
    `Fielded ${Object.keys(references.targets).length} of ${gradedTargets(2000).length} reference targets and ${references.attackers.length} of ${REFERENCE_ATTACKERS.length} attackers`,
  )
  // Tournament lists share most of their units, so most matchups repeat.
  const cache = new CombatAnswerCache(512 * 1024 * 1024, 200_000)
  const calculate = async (requests: CombatRequest[]) =>
    requests.map((request) => {
      const held = cache.read(request)
      if (held) return held
      const answer = resolveCombatRequest(request)
      cache.write(request, answer)
      return answer
    })

  const clean = lists
    .filter(({ imported }) => imported.catalogueId && imported.units.length && !imported.unknown.length && !imported.unplaced.length)
    .toSorted((left, right) => left.listing.list.localeCompare(right.listing.list))
  const measured = []
  let failed = 0
  for (const [index, { listing, imported }] of clean.entries()) {
    const data: PriceInput = {
      catalogueId: imported.catalogueId!,
      detachmentIds: imported.detachmentIds,
      disposition: 'disposition' in imported ? (imported.disposition ?? null) : null,
      limit: 2000,
      units: imported.units,
    }
    const loaded = await catalogues.catalogueFor(data.catalogueId)
    const book = loaded?.index.catalogues.get(data.catalogueId)
    try {
      if (!loaded || !book) throw new Error('its catalogue is unavailable')
      const units = await measureRosterUnits({
        loaded,
        rules: await catalogues.rulesFor(data.catalogueId),
        data,
        references,
        calculate,
      })
      measured.push({ id: listing.list, catalogueName: book.name, units })
    } catch (error) {
      failed++
      console.error(`${listing.list}: not measured, ${errorText(error)}`)
    }
    if ((index + 1) % 100 === 0) console.log(`${index + 1} of ${clean.length} lists measured`)
  }
  if (!measured.length) throw new Error('No tournament list in the window could be measured')

  const { expected, peers } = calibrate(calibrationLists(measured))
  const out = path.resolve(values.out ?? CALIBRATION_FILE)
  fs.writeFileSync(out, calibrationSource({ since, until, drawn: new Date().toISOString().slice(0, 10) }, expected, peers))
  console.log(
    `${lists.length} lists in the window, ${clean.length} imported cleanly, ${measured.length} measured, ${failed} failed. Wrote ${path.relative(process.cwd(), out)}`,
  )
  for (const size of CALIBRATED_SIZES)
    console.log(`${size}: ${Object.keys(peers[size]).length - 1} peer groups of ${MIN_PEERS} or more lists`)
  // A change inside the window leaves that faction's earlier lists on older points; `check` fails only on one after it.
  const inside = pointsChanged(directory, { from: Date.parse(since), to: dayEnd(until) })
  if (inside?.factions.length)
    console.log(
      `Points changed inside the window in these books or their rules versions, so lists from before a change may have used older points: ${described(inside.factions)}`,
    )
  if (inside?.incomplete.length)
    console.log(`Updates inside the window left changes out, so this may miss some: ${inside.incomplete.map(day).join(', ')}`)
}
