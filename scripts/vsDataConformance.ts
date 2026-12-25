/**
 * Runs the conformance suite each pinned VS Data release ships against Praetorium's two readers of it: a list's construction
 * file (`priceVsUnit`, `pointsAt`) and the catalogue's compacted tables (`vsPointsIn`, `compactVsDataRelease`). It downloads the
 * releases, so it needs no snapshot; VS Data's own CI runs the roster fixtures.
 *
 *   pnpm tsx scripts/vsDataConformance.ts [--suites <directory>]    the suites to try instead of the releases' own
 */
import { hash } from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { parseArgs } from 'node:util'
import { conformanceAsset, type Implementation, type Outcome, runConformance, type Suite } from 'vs-data/conformance'
import { countBy } from '../src/core/collections'
import { type VsDataConstruction, vsDataDefinitions } from '../src/core/vsDataConstruction'
import { pointsAt } from '../src/core/vsDataPoints'
import { priceVsUnit } from '../src/core/vsDataRoster'
import { readCatalogueComposition } from '../src/server/catalogueComposition'
import { catalogueSources } from '../src/server/catalogueSources'
import { fetchWithRetry } from '../src/server/fetch'
import { legacyImportIds } from '../src/server/legacyNames'
import { type ReleaseArchive, releasesOf } from '../src/server/releasePins'
import { fetchReleaseInto } from '../src/server/sync'
import { baseRulesVersionIn, frozenNameIn, legacyUnitIds, vsPointsIn } from '../src/server/vsDataPoints'
import { checkVsDataRelease, compactVsDataRelease, retiredVsDataLine, writeVsDataConstruction } from '../src/server/vsDataRelease'
import { mfmPrice } from '../src/shared/mfm'
import { type VsDataSummariesFile, vsDataKey } from '../src/shared/vsData'
import { bookOfKey, datasheetOf, idsIn, vsMfmUnit } from '../src/shared/vsDataPoints'

/** Each reader has to pass at least one of each of its kinds on every release it reads. */
const COVERED = ['points', 'redirect']

type PointsRef = Parameters<NonNullable<Implementation['points']>>[0]['ref']
type UnitRef = Extract<PointsRef, { kind: 'unit' }>

/**
 * A price a unit has only as an ally needs an army that takes Imperial Agents; undefined for a price a Detachment gives it,
 * which no reader asks for.
 */
function armyOf({ faction, composition }: UnitRef) {
  if (composition?.startsWith('as ')) return 'astra-militarum'
  return !composition || composition.startsWith('in an army of ') ? faction : undefined
}

const { values } = parseArgs({ options: { suites: { type: 'string' } } })
const readJson = <T>(file: string) => JSON.parse(fs.readFileSync(file, 'utf8')) as T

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

function lists(file: string): Implementation {
  const definitions = vsDataDefinitions(readJson<VsDataConstruction>(file))
  return {
    points({ ref }) {
      if (ref.kind !== 'unit') {
        const found = pointsAt(definitions.points, ref)
        return found.ok ? { points: found.points } : { miss: found.reason }
      }
      const faction = armyOf(ref)
      if (!faction) return undefined
      const { points, unpriced } = priceVsUnit(
        definitions,
        { faction, detachments: [] },
        {
          unit: ref.unit,
          models: ref.models,
          ...(ref.mix ? { counts: new Map(Object.entries(ref.mix)) } : {}),
          copy: ref.copy ?? 1,
          enhancements: [],
          carried: [],
        },
      )
      return unpriced.length ? {} : { points }
    },
    redirect({ ref, expect }) {
      // A list holds a unit by its own ID, never by an alias of it.
      if (ref.kind !== 'unit' || expect.status === 'aliased') return undefined
      const id = definitions.current(ref.id)
      return { ids: definitions.get('unit', id) ? [id] : [] }
    },
  }
}

function catalogue(directory: string, line: string): Implementation {
  const base = baseRulesVersionIn(directory)
  const edition = line === base ? undefined : line
  const index = vsPointsIn(directory, frozenNameIn(line), edition)
  if (!index) throw new Error(`${line} has no prices`)
  const summaries = readJson<VsDataSummariesFile>(path.join(directory, 'summaries', `${line}.json`))
  const datasheets = [...idsIn(legacyUnitIds, edition ?? null)]
  const detachments = [...idsIn(legacyImportIds.detachments, edition ?? null)]

  return {
    points({ ref }) {
      if (ref.kind === 'detachment' || ref.kind === 'enhancement') {
        const option = detachments.find(([, id]) => id === ref.detachment)?.[0]
        const detachment = option ? index.detachments[option] : undefined
        const points =
          ref.kind === 'detachment' ? detachment?.dp : detachment?.enhancements.find(({ id }) => id === ref.enhancement)?.points
        return { points: points ?? undefined }
      }
      // The tables price a unit by its size alone, and no wargear.
      if (ref.kind === 'wargear' || ref.mix) return undefined
      const faction = armyOf(ref)
      if (!faction) return undefined
      const key = datasheets.find(([, id]) => id === ref.unit)?.[0]
      const book = (key && bookOfKey(key)) ?? Object.keys(index.books).find((id) => index.books[id] === faction)
      const table = key && book ? vsMfmUnit(index, book, datasheetOf(key)) : null
      return { points: (table && mfmPrice(table, ref.models, ref.copy ?? 1)) ?? undefined }
    },
    redirect({ ref, expect }) {
      // Compaction keeps an ID split into several only by the unit that reads it, which a fixture doesn't name.
      if ((ref.kind !== 'unit' && ref.kind !== 'ability') || expect.ids.length > 1) return undefined
      const key = vsDataKey(ref)
      const found =
        Object.keys(summaries.entries).find(
          (entry) => entry === key || (entry.startsWith(`${ref.kind}:`) && summaries.entries[entry]!.includes(ref.id)),
        ) ?? summaries.redirects?.[key]
      return { ids: found ? [found.slice(found.indexOf(':') + 1)] : [] }
    },
  }
}

const counts = (outcomes: readonly Outcome[]) =>
  [...countBy(outcomes, ({ kind }) => kind)].map(([kind, count]) => `${count} ${kind}`).join(', ') || 'none'

function passes(title: string, suite: Suite, reader: Implementation) {
  const report = runConformance(suite, reader)
  console.log(`${title}: passed ${counts(report.passed)}; skipped ${counts(report.skipped)}; failed ${counts(report.failed)}`)
  for (const { kind, name } of report.skipped) if (COVERED.includes(kind)) console.log(`  skipped ${kind} "${name}"`)
  for (const { kind, name, expected, actual } of report.failed)
    console.error(`  failed ${kind} "${name}": expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`)
  const unanswered = COVERED.filter((kind) => !report.passed.some((outcome) => outcome.kind === kind))
  for (const kind of unanswered) console.error(`  no ${kind} fixture passed`)
  return !report.failed.length && !unanswered.length
}

const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'vs-data-conformance-'))
const results: boolean[] = []
try {
  fs.mkdirSync(path.join(directory, 'summaries'))
  fs.copyFileSync('catalogue/composition.json', path.join(directory, 'composition.json'))
  const editions = readCatalogueComposition(directory)!.editions.map(({ edition }) => edition)
  // One at a time: compacting blocks the event loop, so another release's download would run into its timeout.
  for (const [at, release] of releasesOf(catalogueSources.summaries!).entries()) {
    const [, line, version] = /^rules-(.+)-v(\d+\.\d+\.\d+)$/.exec(release.release) ?? []
    if (!line || !version) throw new Error(`${release.release} is not a rules release`)
    const suite = await suiteOf(release, line, version)
    const unpacked = path.join(directory, 'release')
    await fetchReleaseInto(release, unpacked)
    // As a catalogue build keeps them (`materializeSummaries`): a line no longer offered keeps its construction file alone.
    const retired = at > 0 ? retiredVsDataLine(unpacked, editions, release.release) : null
    const name = retired ?? checkVsDataRelease(unpacked, editions)
    const construction = path.join(directory, 'summaries', `${name}.construction.json`)
    writeVsDataConstruction(unpacked, construction)
    results.push(passes(`${release.release} lists`, suite, lists(construction)))
    if (retired) continue
    compactVsDataRelease(unpacked, path.join(directory, 'summaries', `${name}.json`))
    results.push(passes(`${release.release} catalogue`, suite, catalogue(directory, name)))
  }
} finally {
  fs.rmSync(directory, { recursive: true, force: true })
}
if (!results.every(Boolean)) process.exitCode = 1
