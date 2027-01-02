import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { expect, it } from 'vitest'
import { parse } from 'yaml'
import { importClosures } from './lib/moduleGraph'
import { DECIDING_FILES, LANES, lanesPassedInFull, type Selected } from './testedLanes'

const jobs = [
  'changes / changes',
  'static-lane / static',
  'unit-lane / unit',
  'integration-lane / integration suites (1)',
  'integration-lane / integration suites (2)',
  'integration-lane / integration',
  'integration-lane / client-text',
  'build-lane / build',
  'browser-build / Browser-test build',
  'e2e-lane / E2E runner 1 of 2',
  'e2e-lane / E2E runner 2 of 2',
  'points-lane / points',
  'ready',
].map((name) => ({ name, conclusion: 'success' }))
const suites = ['isolated a.integration.test.ts', 'client-text b.integration.test.ts']
const everything: Selected = { runtime: true, points: true, e2e: 'all', integration: { changed: suites, all: suites } }

it('skips every lane a pull request ran in full', () => {
  expect(lanesPassedInFull(jobs, everything)).toEqual([...LANES])
})

it.each<[string, Partial<Selected>, string[]]>([
  ['browser tests narrowed to some specs', { e2e: 'e2e/battle.spec.ts' }, ['static', 'unit', 'integration', 'build', 'points']],
  ['no browser test', { e2e: '' }, ['static', 'unit', 'integration', 'build', 'points']],
  [
    'integration suites narrowed to some',
    { integration: { changed: suites.slice(1), all: suites } },
    ['static', 'unit', 'build', 'e2e', 'points'],
  ],
  ['integration suites that could not be listed', { integration: { changed: [], all: [] } }, ['static', 'unit', 'build', 'e2e', 'points']],
  ['no points check', { points: false }, ['static', 'unit', 'integration', 'build', 'e2e']],
  ['documentation only', { runtime: false }, []],
])('runs what a pull request left out: %s', (_, narrowed, lanes) => {
  expect(lanesPassedInFull(jobs, { ...everything, ...narrowed })).toEqual(lanes)
})

it.each(['skipped', 'failure', 'cancelled', null])('runs a lane with a job that ended as %s', (conclusion) => {
  const ended = jobs.map((job) => (job.name === 'e2e-lane / E2E runner 2 of 2' ? { ...job, conclusion } : job))
  expect(lanesPassedInFull(ended, everything)).not.toContain('e2e')
})

it('runs a lane the run lists only as a skipped call', () => {
  const skipped = [...jobs.filter(({ name }) => !name.startsWith('e2e-lane')), { name: 'e2e-lane', conclusion: 'skipped' }]
  expect(lanesPassedInFull(skipped, everything)).not.toContain('e2e')
})

const workflow = (file: string) => fs.readFileSync(new URL(`../.github/workflows/${file}`, import.meta.url), 'utf8')

it.each(LANES)('skips the %s lane on main only by its own name', (lane) => {
  const { jobs: calls } = parse(workflow('ci.yml')) as { jobs: Record<string, { if?: string; needs: string | string[] }> }
  const call = calls[`${lane}-lane`]!
  expect([call.needs].flat()).toContain('changes')
  expect([...call.if!.matchAll(/!contains\(needs\.changes\.outputs\.tested, '(\w+)'\)/g)].map(([, name]) => name)).toEqual([lane])
})

// GitHub refuses to start a run whose called workflow asks for more than its caller grants.
it('grants the scope job exactly what it asks for', () => {
  type Jobs = { jobs: { changes: { permissions: Record<string, string> } } }
  const asked = (parse(workflow('ci-scope.yml')) as Jobs).jobs.changes.permissions
  expect(asked).toMatchObject({ actions: 'read' })
  expect((parse(workflow('ci.yml')) as Jobs).jobs.changes.permissions).toEqual(asked)
})

// A skipped lane passes its required check, so a pull request must never get an answer, and a failed lookup must not stop main's run.
it('looks for a tested merge only on main, and never fails the job over it', () => {
  type Step = { id?: string; if?: string; 'continue-on-error'?: boolean }
  const { on, jobs: scope } = parse(workflow('ci-scope.yml')) as {
    on: { workflow_call: { outputs: { tested: { value: string } } } }
    jobs: { changes: { outputs: Record<string, string>; steps: Step[] } }
  }
  const { changes } = scope
  expect(on.workflow_call.outputs.tested.value).toBe('${{ jobs.changes.outputs.tested }}')
  const steps = changes.steps.slice(changes.steps.findIndex(({ id }) => id === 'run'))
  expect(changes.outputs.tested).toBe('${{ steps.tested.outputs.lanes }}')
  expect(steps.map(({ id, if: condition, 'continue-on-error': tolerated }) => [id, condition, tolerated])).toEqual([
    ['run', "github.event_name == 'push'", true],
    [undefined, "steps.run.outputs.id != ''", true],
    ['tested', "steps.run.outputs.id != ''", true],
  ])
})

// A pull request could otherwise weaken a helper and vouch for its own merge with it.
it('lists every file that decides whether main skips a lane', async () => {
  const script = fs.readFileSync(new URL('testedLanes.ts', import.meta.url), 'utf8')
  // Every repository file the script names, so a selection it starts to run is followed too.
  const named = [...script.matchAll(/'((?:scripts\/|vitest\.)[\w./]+\.ts)'/g)].map(([, file]) => file!)
  const closures = await importClosures(path.join(import.meta.dirname, '..'), [...new Set(named)])
  expect(DECIDING_FILES).toEqual([...new Set([...closures.values()].flat())].toSorted())
})

// Main skips a lane on the word of a pull request's run, so a lane that did less there unseen would run nowhere. A new
// place that reads the event belongs in `Selected` before it is listed here.
it('knows everything that can make a lane depend on the event', () => {
  const grep = (...args: string[]) =>
    execFileSync(
      'git',
      ['grep', '-I', '-E', '-e', 'GITHUB_(EVENT|REF|HEAD_REF|BASE_REF)|github\\.(event|ref|head_ref|base_ref)', ...args],
      { cwd: new URL('..', import.meta.url), encoding: 'utf8' },
    )
      .trim()
      .split('\n')
  expect(grep('--', '.github/workflows/ci*.yml', ':!.github/workflows/ci-scope.yml')).toEqual([
    ".github/workflows/ci-build.yml:            if: github.event_name == 'pull_request'",
    ".github/workflows/ci-integration.yml:  CHANGED: ${{ github.event_name == 'pull_request' && '--changed HEAD^1 --passWithNoTests' || '' }}",
    '.github/workflows/ci.yml:  group: ${{ github.workflow }}-${{ github.event.pull_request.number || github.ref }}',
    ".github/workflows/ci.yml:  cancel-in-progress: ${{ github.event_name == 'pull_request' }}",
    ".github/workflows/ci.yml:    if: always() && github.event_name == 'push'",
  ])
  expect(grep('-l', '--', ':!.github/workflows')).toEqual([
    'scripts/ciScope.integration.test.ts',
    'scripts/ciScope.ts',
    'scripts/laneScope.ts',
    'scripts/mobileDeliveryPlan.integration.test.ts',
    'scripts/mobileDeliveryPlan.ts',
    'scripts/testedLanes.test.ts',
    'scripts/testedLanes.ts',
  ])
})
