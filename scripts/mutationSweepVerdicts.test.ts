import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { expect, it } from 'vitest'
import { readTestRun, runShard } from './mutationSweep'
import type { SweepReport } from './mutationSweepReporter'

const fixtures = {
  'killed.test.ts': `it('checks the value', () => expect(value).toBe(1))`,
  'survived.test.ts': `it('accepts a positive value', () => expect(value).toBeGreaterThan(0))`,
  'hook.test.ts': `beforeEach(() => expect(value).toBe(1))
it('runs after setup', () => expect(value).toBeGreaterThan(0))`,
  'load.test.ts': `if (value !== 1) throw new Error('module setup failed')
it('loads the value', () => expect(value).toBe(1))`,
  'retried.test.ts': `import { appendFileSync } from 'node:fs'
it('checks the value on each attempt', { retry: 1 }, () => {
  appendFileSync('attempts', String(value))
  expect(value).toBe(1)
})`,
}

it('credits test assertions and checkpoints each verdict from real Vitest reports', { timeout: 15_000 }, () => {
  const directory = mkdtempSync(join(tmpdir(), 'mutation-verdicts-'))
  try {
    mkdirSync(join(directory, 'src'))
    symlinkSync(join(import.meta.dirname, '..', 'node_modules'), join(directory, 'node_modules'), 'dir')
    writeFileSync(
      join(directory, 'vitest.config.mjs'),
      `export default { test: { include: ['src/*.test.{ts,tsx}'], fileParallelism: false } }`,
    )
    for (const [file, code] of Object.entries({ ...fixtures, 'survived.test.tsx': fixtures['survived.test.ts'] })) {
      writeFileSync(
        join(directory, 'src', file),
        `import { beforeEach, expect, it } from 'vitest'\nimport { value } from './value'\n${code}\n`,
      )
    }

    const vitest = fileURLToPath(new URL('vitest.mjs', import.meta.resolve('vitest/package.json')))
    const reporter = join(import.meta.dirname, 'mutationSweepReporter.ts')
    const reportFile = join(directory, 'report.json')
    const sourceFile = join(directory, 'src', 'value.ts')
    const files = Object.keys(fixtures).map((file) => `src/${file}`)
    const run = (value: number, status: number) => {
      writeFileSync(sourceFile, `export const value = ${value}\n`)
      rmSync(reportFile, { force: true })
      const result = spawnSync(process.execPath, [vitest, 'run', '--retry=0', '--reporter', reporter, ...files], {
        cwd: directory,
        env: { ...process.env, MUTATION_SWEEP_REPORT: reportFile },
        encoding: 'utf8',
        timeout: 6_000,
      })
      if (result.status !== status) throw new Error(`Vitest fixture exited ${result.status}: ${result.stderr}`)
      return JSON.parse(readFileSync(reportFile, 'utf8')) as SweepReport
    }

    const unmutated = run(1, 0)
    const mutated = run(2, 1)
    expect(readFileSync(join(directory, 'attempts'), 'utf8')).toBe('122')
    writeFileSync(sourceFile, 'export const value = 1\n')

    const reportFor = (report: SweepReport, file: string): SweepReport => ({
      ...report,
      modules: report.modules.filter((module) => module.file === file),
    })
    const control = Object.fromEntries(
      files.map((file) => {
        const baseline = readTestRun(reportFor(unmutated, file), [file], 0)
        if (!baseline) throw new Error(`Missing passing fixture control: ${file}`)
        return [JSON.stringify([file]), baseline.executed]
      }),
    )
    expect(() => readTestRun(unmutated, files, 0)).toThrow('Vitest also ran these unrequested files: src/survived.test.tsx')

    const output = join(directory, 'shard-0.json')
    const checkpoints: number[] = []
    const sourceAtRun: string[] = []
    const mutants = files.map((file) => ({ file: sourceFile, find: 'value = 1', replace: 'value = 2', tests: [file] }))
    const results = runShard(output, { head: 'test', total: mutants.length, results: [] }, mutants.entries(), control, ([file]) => {
      checkpoints.push(JSON.parse(readFileSync(output, 'utf8')).results.length)
      sourceAtRun.push(readFileSync(sourceFile, 'utf8'))
      return readTestRun(reportFor(mutated, file!), [file!], file === 'src/survived.test.ts' ? 0 : 1)
    })

    expect(results.map(({ status }) => status)).toEqual(['killed', 'survived', 'inconclusive', 'inconclusive', 'inconclusive'])
    expect(results[0]?.by).toBe('src/killed.test.ts > checks the value')
    expect(checkpoints).toEqual([0, 1, 2, 3, 4])
    expect(JSON.parse(readFileSync(output, 'utf8'))).toMatchObject({ results })
    expect(sourceAtRun).toEqual(Array(5).fill('export const value = 2\n'))
    expect(readFileSync(sourceFile, 'utf8')).toBe('export const value = 1\n')
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
})
