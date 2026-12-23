/**
 * Runs the conformance suite each pinned VS Data release ships against what Praetorium computes itself: points through
 * `vsPointsIn` and `pointsAt`, and redirects through its compaction (`compactVsDataRelease`, `writeVsDataConstruction`).
 * A suite's roster fixtures run in VS Data's own CI, since the checker that answers them is VS Data's.
 *
 *   pnpm tsx scripts/vsDataConformance.ts [--suites <directory>]
 *
 * It downloads the pinned releases and compacts them with this checkout's code, so it needs no catalogue snapshot.
 * `--suites` reads the suites from a directory instead of from the releases, to try one no release ships yet.
 */
import { hash } from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { parseArgs } from 'node:util'
import { conformanceAsset, type Implementation, type Outcome, runConformance, type Suite } from 'vs-data/conformance'
import { countBy } from '../src/core/collections'
import { type VsDataConstruction, vsDataDefinitions } from '../src/core/vsDataConstruction'
import { costRowFor, pointsAt } from '../src/core/vsDataPoints'
import { catalogueSources } from '../src/server/catalogueSources'
import { fetchWithRetry } from '../src/server/fetch'
import { legacyImportIds } from '../src/server/legacyNames'
import { type ReleaseArchive, releasesOf } from '../src/server/releasePins'
import { fetchReleaseInto } from '../src/server/sync'
import { baseRulesVersionIn, frozenNameIn, legacyUnitIds, vsPointsIn } from '../src/server/vsDataPoints'
import { compactVsDataRelease, writeVsDataConstruction } from '../src/server/vsDataRelease'
import { mfmPrice } from '../src/shared/mfm'
import { type VsDataSummariesFile, vsDataKey } from '../src/shared/vsData'
import { bookOfKey, datasheetOf, idsIn, inBook, vsMfmUnit } from '../src/shared/vsDataPoints'

/** The kinds Praetorium answers, each of which has to pass on every pinned release. */
const COVERED = ['points', 'redirect']
/** An army that takes Imperial Agents as allies, for a price a unit has only outside its own army. */
const ALLIED_ARMY = 'astra-militarum'

const { values } = parseArgs({ options: { suites: { type: 'string' } } })
const readJson = <T>(file: string) => JSON.parse(fs.readFileSync(file, 'utf8')) as T

/** The suite `release` ships, checked against its `SHA256SUMS`. */
async function suiteOf(release: ReleaseArchive, line: string, version: string): Promise<Suite> {
  const asset = conformanceAsset(line, version)
  if (values.suites) return readJson(path.join(values.suites, `${line}.json`))
  const download = async (name: string) => {
    const response = await fetchWithRetry(`https://github.com/${release.repository}/releases/download/${release.release}/${name}`)
    if (!response.ok) throw new Error(`${release.release}/${name} answered ${response.status}`)
    return response.text()
  }
  const listed = (await download('SHA256SUMS')).split('\n').find((entry) => entry.endsWith(` ${asset}`))
  if (!listed) throw new Error(`${release.release} ships no conformance suite`)
  const text = await download(asset)
  if (hash('sha256', text) !== listed.slice(0, 64)) throw new Error(`${release.release}/${asset} does not match its SHA256SUMS checksum`)
  return JSON.parse(text) as Suite
}

/** Praetorium's answers for the release line compacted into `directory`, the base rules version's or an earlier one. */
function praetorium(directory: string, line: string): Implementation {
  const base = baseRulesVersionIn(directory)
  const edition = line === base ? undefined : line
  const index = vsPointsIn(directory, frozenNameIn(base), edition)
  if (!index) throw new Error(`${line} has no prices`)
  const definitions = vsDataDefinitions(readJson<VsDataConstruction>(path.join(directory, 'summaries', `${line}.construction.json`)))
  const summaries = readJson<VsDataSummariesFile>(path.join(directory, 'summaries', `${line}.json`))
  const datasheets = [...idsIn(legacyUnitIds, edition ?? null)]
  const detachments = [...idsIn(legacyImportIds.detachments, edition ?? null)]
  const bookOf = (faction: string) => Object.keys(index.books).find((book) => index.books[book] === faction)

  return {
    points({ ref }) {
      // Wargear is priced from the release's points snapshots; `vsPointsIn` holds units, Detachments and Enhancements.
      if (ref.kind === 'wargear') {
        const found = pointsAt(definitions.points, ref)
        return found.ok ? { points: found.points } : { miss: found.reason }
      }
      if (ref.kind === 'detachment' || ref.kind === 'enhancement') {
        const option = detachments.find(([, id]) => id === ref.detachment)?.[0]
        const detachment = option ? index.detachments[option] : undefined
        const points =
          ref.kind === 'detachment' ? detachment?.dp : detachment?.enhancements.find(({ id }) => id === ref.enhancement)?.points
        return { points: points ?? undefined }
      }
      const key = datasheets.find(([, id]) => id === ref.unit)?.[0]
      const book = bookOf(ref.composition?.startsWith('as ') ? ALLIED_ARMY : ref.faction)
      if (!key || !book) return {}
      const list = bookOfKey(key) ?? book
      const table = vsMfmUnit(index, list, datasheetOf(key))
      const copy = ref.copy ?? 1
      if (ref.mix) {
        const tier = inBook(index.units, list, datasheetOf(key))?.tiers.find(
          ({ copies }) => copy >= copies.from && copy <= (copies.to ?? copy),
        )
        const rows = tier?.costs.filter(({ models }) => models === ref.models) ?? []
        const points = costRowFor(rows, { detachments: [], armies: [], mix: ref.mix })?.points
        return { points: typeof points === 'number' ? points : undefined }
      }
      return { points: (table && mfmPrice(table, ref.models, copy)) ?? undefined }
    },
    redirect({ ref, expect }) {
      // Compaction keeps units and rule summaries. It keeps an ID split into several only by the unit that reads it, which
      // a fixture doesn't name.
      if ((ref.kind !== 'unit' && ref.kind !== 'ability') || expect.ids.length > 1) return undefined
      const key = vsDataKey(ref)
      const idOf = (found: string) => found.slice(found.indexOf(':') + 1)
      const held = Object.keys(summaries.entries).find(
        (entry) => entry === key || (entry.startsWith(`${ref.kind}:`) && summaries.entries[entry]!.includes(ref.id)),
      )
      const found = held ?? summaries.redirects?.[key]
      // A saved pick reads its unit through the construction, a summary through the redirects, so both have to agree.
      if (ref.kind === 'unit' && !held && definitions.current(ref.id) !== (found ? idOf(found) : ref.id))
        return { ids: [definitions.current(ref.id)] }
      return { ids: found ? [idOf(found)] : [] }
    },
  }
}

const counts = (outcomes: readonly Outcome[]) =>
  [...countBy(outcomes, ({ kind }) => kind)].map(([kind, count]) => `${count} ${kind}`).join(', ') || 'none'

const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'vs-data-conformance-'))
let failed = false
try {
  fs.mkdirSync(path.join(directory, 'summaries'))
  fs.copyFileSync('catalogue/composition.json', path.join(directory, 'composition.json'))
  // One at a time: compacting blocks the event loop, so another release's download would run into its timeout.
  for (const release of releasesOf(catalogueSources.summaries!)) {
    const [, line, version] = /^rules-(.+)-v(\d+\.\d+\.\d+)$/.exec(release.release) ?? []
    if (!line || !version) throw new Error(`${release.release} is not a rules release`)
    const suite = await suiteOf(release, line, version)
    const unpacked = path.join(directory, 'release')
    await fetchReleaseInto(release, unpacked)
    writeVsDataConstruction(unpacked, path.join(directory, 'summaries', `${line}.construction.json`))
    compactVsDataRelease(unpacked, path.join(directory, 'summaries', `${line}.json`))
    const report = runConformance(suite, praetorium(directory, line))
    console.log(`${release.release}: passed ${counts(report.passed)}; skipped ${counts(report.skipped)}; failed ${counts(report.failed)}`)
    for (const { kind, name } of report.skipped) if (COVERED.includes(kind)) console.log(`  skipped ${kind} "${name}"`)
    for (const { kind, name, expected, actual } of report.failed)
      console.error(`  failed ${kind} "${name}": expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`)
    const unanswered = COVERED.filter((kind) => !report.passed.some((outcome) => outcome.kind === kind))
    for (const kind of unanswered) console.error(`  no ${kind} fixture passed`)
    if (report.failed.length || unanswered.length) failed = true
  }
} finally {
  fs.rmSync(directory, { recursive: true, force: true })
}
if (failed) process.exitCode = 1
