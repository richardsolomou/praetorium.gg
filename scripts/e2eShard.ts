/**
 * Packs tests onto CI runners by recorded duration, since Playwright shards by count and a few long journeys decide how long a
 * runner takes.
 *
 *   tsx scripts/e2eShard.ts --plan <playwright --list JSON> <dir> <most runners>   writes <dir>/<runner>.txt for --test-list and prints the count
 *   tsx scripts/e2eShard.ts --record <report.json>...                             updates e2e/durations.json
 *   node scripts/e2eShard.ts --summary <report.json>                             prints retries for the CI summary
 */
import fs from 'node:fs'
import path from 'node:path'
import { isEntryPoint } from './lib/entryPoint.ts'

type Attachment = { name: string; path?: string }
type TestReport = { status?: string; results?: { status: string; duration: number; attachments?: Attachment[] }[] }
type SpecReport = { title: string; tests?: TestReport[] }
type Suite = { title: string; file: string; specs?: SpecReport[]; suites?: Suite[] }
export type Report = { suites: Suite[] }
type Durations = Record<string, number>

const durationsFile = path.join(import.meta.dirname, '..', 'e2e', 'durations.json')

export function specsOf(report: Report) {
  const specs: { title: string; spec: SpecReport }[] = []
  const walk = (suite: Suite, titlePath: string[]) => {
    for (const spec of suite.specs ?? []) specs.push({ title: [...titlePath, spec.title].join(' › '), spec })
    for (const child of suite.suites ?? []) walk(child, [...titlePath, child.title])
  }
  for (const file of report.suites) walk(file, [file.file])
  return specs
}

export const testTitles = (report: Report) => specsOf(report).map(({ title }) => title)

export function retrySummary(report: Report) {
  return specsOf(report).flatMap(({ title, spec }) =>
    (spec.tests ?? []).flatMap(({ status, results = [] }) => {
      if (results.length < 2 && status !== 'flaky') return []
      const attempts = results.map((result) => result.status).join(' → ')
      return `${status === 'flaky' ? 'Flaky' : 'Retried'} | ${title.replace(/\s+/g, ' ')} | ${attempts}`
    }),
  )
}

/** A failure or timeout says nothing about a test's usual length. */
export function recordedDurations(report: Report): Durations {
  const durations: Durations = {}
  for (const { title, spec } of specsOf(report)) {
    const results = spec.tests?.flatMap((test) => test.results ?? []) ?? []
    if (results.length > 0 && results.every((result) => result.status === 'passed')) {
      durations[title] = Math.round(results.reduce((sum, result) => sum + result.duration, 0) / 100) / 10
    }
  }
  return durations
}

export function medianDurations(reports: readonly Report[]): Durations {
  const seconds = new Map<string, number[]>()
  for (const report of reports)
    for (const [title, duration] of Object.entries(recordedDurations(report))) seconds.set(title, [...(seconds.get(title) ?? []), duration])
  return Object.fromEntries(
    [...seconds].map(([title, values]) => {
      const sorted = values.toSorted((left, right) => left - right)
      const middle = Math.floor(sorted.length / 2)
      return [title, sorted.length % 2 ? sorted[middle]! : Math.round(((sorted[middle - 1]! + sorted[middle]!) / 2) * 10) / 10]
    }),
  )
}

/**
 * Fills the 16 runners ci-browser-build.yml allows with the full suite; set it again after recording e2e/durations.json, whose
 * times grow with `runnerWorkers`.
 */
export const runnerSeconds = 110
/** Two workers leave a runner's processors idle a quarter of the time; the third saves about 8%. */
export const runnerWorkers = 3

export function planShards(titles: readonly string[], durations: Durations, mostRunners: number) {
  if (!Number.isInteger(mostRunners) || mostRunners < 1) throw new Error(`runners must be a positive integer, got ${mostRunners}`)
  const known = titles.flatMap((title) => durations[title] ?? []).toSorted((left, right) => left - right)
  const median = known[Math.floor(known.length / 2)] ?? 1
  const longestFirst = titles
    .map((title, index) => ({ title, index, seconds: durations[title] ?? median }))
    .toSorted((left, right) => right.seconds - left.seconds || left.index - right.index)
  const total = longestFirst.reduce((sum, { seconds }) => sum + seconds, 0)
  const runners = Math.max(1, Math.min(mostRunners, titles.length, Math.ceil(total / (runnerSeconds * runnerWorkers))))
  const loads = Array.from({ length: runners }, () => 0)
  const runnerOf: number[] = []
  for (const { index, seconds } of longestFirst) {
    const runner = loads.indexOf(Math.min(...loads))
    loads[runner]! += seconds
    runnerOf[index] = runner
  }
  return loads.map((_, runner) => titles.filter((_title, index) => runnerOf[index] === runner))
}

const readJson = <T>(file: string): T => JSON.parse(fs.readFileSync(file, 'utf8')) as T

if (isEntryPoint(import.meta.url)) {
  const arguments_ = process.argv.slice(2)
  if (arguments_[0] === '--record') {
    const reports = arguments_.slice(1)
    if (reports.length === 0) throw new Error('usage: e2eShard.ts --record <report.json>...')
    const parsed = reports.map((report) => readJson<Report>(report))
    const listed = new Set(parsed.flatMap(testTitles))
    const kept = Object.entries(readJson<Durations>(durationsFile)).filter(([title]) => listed.has(title))
    const durations: Durations = { ...Object.fromEntries(kept), ...medianDurations(parsed) }
    const sorted = Object.fromEntries(Object.entries(durations).toSorted(([left], [right]) => left.localeCompare(right)))
    fs.writeFileSync(durationsFile, `${JSON.stringify(sorted, null, 2)}\n`)
  } else if (arguments_[0] === '--plan') {
    const [, listFile, directory, mostRunners] = arguments_
    if (!listFile || !directory || !mostRunners) throw new Error('usage: e2eShard.ts --plan <tests.json> <dir> <most runners>')
    const titles = testTitles(readJson(listFile))
    if (titles.length === 0) throw new Error(`${listFile} lists no tests`)
    const shards = planShards(titles, readJson(durationsFile), Number(mostRunners))
    fs.mkdirSync(directory, { recursive: true })
    shards.forEach((shard, index) => fs.writeFileSync(path.join(directory, `${index + 1}.txt`), `${shard.join('\n')}\n`))
    console.log(shards.length)
  } else if (arguments_[0] === '--summary' && arguments_.length === 2) {
    const retries = retrySummary(readJson<Report>(arguments_[1]!))
    console.log(`\n### Browser test retries\n\n${retries.length ? `\`\`\`text\n${retries.join('\n')}\n\`\`\`` : 'No tests retried.'}`)
  } else {
    throw new Error('usage: e2eShard.ts --plan <tests.json> <dir> <most runners> | --record <report.json>... | --summary <report.json>')
  }
}
