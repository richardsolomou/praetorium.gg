// Dispatch Mutation sweep with a full head SHA, a suite (unit or integration), and a JSON array of
// {"file":"src/...ts","find":"unique source text","replace":"mutated text","tests":["src/...test.ts"]}.
// Download the artifacts with `gh run download <run> --pattern 'mutation-sweep-*' --dir <directory>`.
// On the tested head, capture them with
// hedge proof run --kind mutation-sweep -- node scripts/mutationSweep.ts collect /path/to/mutation-sweep-*/shard-*.json
import { execFileSync, spawnSync } from 'node:child_process'
import { readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join, normalize } from 'node:path'
import { isEntryPoint } from './lib/entryPoint.ts'
import type { SweepReport } from './mutationSweepReporter.ts'

type Mutant = { file: string; find: string; replace: string; tests: string[] }
type Result = { index: number; file: string; line: number; status: 'killed' | 'survived' | 'inconclusive'; by?: string }
type Shard = { head: string; total: number; results: Result[] }
type Control = Record<string, string[]>

const read = <T>(file: string): T => JSON.parse(readFileSync(file, 'utf8')) as T
const sha = () => execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim()
const testPath = /^(src|scripts)\/[\w./$-]+\.test\.tsx?$/
const pathInTree = (file: unknown, pattern: RegExp): file is string =>
  typeof file === 'string' && normalize(file) === file && pattern.test(file)

function manifest(): Mutant[] {
  const parsed: unknown = JSON.parse(process.env.SWEEP_MUTANTS ?? '')
  if (!Array.isArray(parsed) || !parsed.length) throw new Error('The mutant list must be a nonempty JSON array')
  return parsed.map((entry, index) => {
    const mutant = entry as Partial<Mutant> | null
    if (
      !mutant ||
      !pathInTree(mutant.file, /^(src|scripts)\/[\w./$-]+\.tsx?$/) ||
      testPath.test(mutant.file) ||
      typeof mutant.find !== 'string' ||
      !mutant.find.length ||
      typeof mutant.replace !== 'string' ||
      mutant.find === mutant.replace ||
      !Array.isArray(mutant.tests) ||
      !mutant.tests.length ||
      !mutant.tests.every((file) => pathInTree(file, testPath))
    ) {
      throw new Error(`Mutant ${index + 1} needs a source file, unique find text, a different replacement and named test files`)
    }
    return { file: mutant.file, find: mutant.find, replace: mutant.replace, tests: [...new Set(mutant.tests)].toSorted() }
  })
}

function prepare(mutant: Mutant) {
  const original = readFileSync(mutant.file, 'utf8')
  const at = original.indexOf(mutant.find)
  if (at < 0 || original.indexOf(mutant.find, at + 1) >= 0) throw new Error(`${mutant.file} must contain exactly one match`)
  let common = 0
  while (common < mutant.find.length && mutant.find[common] === mutant.replace[common]) common++
  return {
    original,
    changed: original.slice(0, at) + mutant.replace + original.slice(at + mutant.find.length),
    line: original.slice(0, at + common).split('\n').length,
  }
}

function runTests(files: string[], directory: string) {
  const output = join(directory, 'test-report.json')
  rmSync(output, { force: true })
  // GNU timeout signals the process group, including Vitest workers that pnpm spawned.
  const run = spawnSync(
    'timeout',
    [
      '--signal=KILL',
      '10m',
      'pnpm',
      'exec',
      'vitest',
      'run',
      '--config',
      `vitest.${process.env.SWEEP_SUITE}.config.ts`,
      '--retry=0',
      '--reporter=default',
      '--reporter',
      join(import.meta.dirname, 'mutationSweepReporter.ts'),
      ...files,
    ],
    { env: { ...process.env, TZ: 'UTC', MUTATION_SWEEP_REPORT: output }, stdio: 'inherit' },
  )
  if (run.status !== 0 && run.status !== 1) return
  return readTestRun(read<SweepReport>(output), files, run.status)
}

export function readTestRun(report: SweepReport, files: readonly string[], status: number) {
  const reported = new Set(report.modules.map(({ file }) => file))
  const extra = [...reported].filter((file) => !files.includes(file)).toSorted()
  if (extra.length) throw new Error(`Vitest also ran these unrequested files: ${extra.join(', ')} (requested: ${files.join(', ')})`)
  if (report.interrupted || files.some((file) => !reported.has(file))) return
  if (report.modules.some((module) => module.error || !module.tests.some(({ state }) => state === 'passed' || state === 'failed'))) return
  const tests = report.modules.flatMap((module) => module.tests.map((test) => ({ ...test, file: module.file })))
  if (tests.some(({ state }) => state === 'pending')) return
  const executed = tests
    .filter(({ state }) => state === 'passed' || state === 'failed')
    .map(({ id }) => id)
    .toSorted()
  const failed = tests.filter(({ state }) => state === 'failed')
  if (status !== (failed.length ? 1 : 0)) return
  return { executed, failed }
}

export function runShard(
  output: string,
  shard: Shard,
  mutants: Iterable<[number, Mutant]>,
  control: Control,
  runTestsForMutant: (files: string[]) => ReturnType<typeof readTestRun>,
) {
  const checkpoint = () => {
    writeFileSync(`${output}.tmp`, JSON.stringify(shard))
    renameSync(`${output}.tmp`, output)
  }
  checkpoint()
  for (const [index, mutant] of mutants) {
    const { original, changed, line } = prepare(mutant)
    const expected = control[JSON.stringify(mutant.tests)]
    let result: Result = { index, file: mutant.file, line, status: 'inconclusive' }
    try {
      writeFileSync(mutant.file, changed)
      const run = runTestsForMutant(mutant.tests)
      if (run && expected && JSON.stringify(run.executed) === JSON.stringify(expected)) {
        const [killer] = run.failed
        if (!killer) result = { ...result, status: 'survived' }
        else if (run.failed.every(({ assertion }) => assertion)) {
          result = { ...result, status: 'killed', by: `${killer.file} > ${killer.name.replace(/\s+/g, ' ')}` }
        }
      }
    } catch (error) {
      console.error(error)
    } finally {
      writeFileSync(mutant.file, original)
    }
    shard.results.push(result)
    checkpoint()
    console.log(JSON.stringify(result))
  }
  return shard.results
}

function collect(files: string[]) {
  const head = sha()
  const shards = files.map((file) => read<Shard>(file))
  const total = shards[0]?.total
  const results = shards.flatMap((shard) => shard.results).toSorted((left, right) => left.index - right.index)
  const seen = new Set(results.map(({ index }) => index))
  if (
    !total ||
    !Number.isSafeInteger(total) ||
    total < 1 ||
    shards.some((shard) => shard.head !== head || shard.total !== total) ||
    seen.size !== results.length ||
    results.some(({ index }) => !Number.isInteger(index) || index < 0 || index >= total)
  ) {
    throw new Error(`Expected every mutation sweep result for ${head} exactly once`)
  }
  const missing: string[] = []
  let next = 1
  for (const { index } of [...results, { index: total }]) {
    if (next <= index) missing.push(next === index ? String(next) : `${next}-${index}`)
    next = index + 2
  }
  if (missing.length) throw new Error(`Missing mutation sweep results for ${head}: mutants ${missing.join(', ')}`)
  for (const { file, line, status, by } of results) {
    console.log(status === 'killed' ? `killed ${file}:${line} by ${by}` : `${status} ${file}:${line}`)
  }
}

function main([command, ...args]: string[]) {
  if (command === 'collect') return collect(args)
  const head = process.env.SWEEP_HEAD ?? ''
  if (!/^[0-9a-f]{40}$/.test(head)) throw new Error('Provide the full 40-character head SHA')
  if (!['unit', 'integration'].includes(process.env.SWEEP_SUITE ?? '')) throw new Error('Choose unit or integration tests')
  const mutants = manifest()
  const shards = Math.min(8, mutants.length)
  if (command === 'plan') {
    console.log(JSON.stringify(Array.from({ length: shards }, (_, index) => index)))
  } else {
    if (sha() !== head) throw new Error(`The subject checkout must be at ${head}`)
    execFileSync('git', ['diff', '--exit-code', '--quiet', 'HEAD', '--'])
    const directory = args[0]
    if (!directory) throw new Error('Supply the absolute directory for sweep results')
    const controlFile = join(directory, 'control.json')
    if (command === 'control') {
      mutants.forEach(prepare)
      const control: Control = {}
      for (const { tests } of mutants) {
        const key = JSON.stringify(tests)
        if (control[key]) continue
        const run = runTests(tests, directory)
        if (!run || run.failed.length) throw new Error(`The unmutated control did not pass: ${tests.join(', ')}`)
        control[key] = run.executed
      }
      writeFileSync(controlFile, JSON.stringify(control))
    } else if (command === 'shard') {
      const shard = Number(args[1])
      if (!Number.isInteger(shard) || shard < 0 || shard >= shards) throw new Error('Invalid shard number')
      const control = read<Control>(controlFile)
      const results = runShard(
        join(directory, `shard-${shard}.json`),
        { head, total: mutants.length, results: [] },
        Array.from(mutants.entries()).filter(([index]) => index % shards === shard),
        control,
        (files) => runTests(files, directory),
      )
      if (results.some(({ status }) => status !== 'killed')) process.exitCode = 1
    } else throw new Error('Use plan, control, shard or collect')
  }
}

if (isEntryPoint(import.meta.url)) main(process.argv.slice(2))
