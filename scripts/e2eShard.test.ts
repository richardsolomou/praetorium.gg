import { expect, it } from 'vitest'
import { medianDurations, planShards, recordedDurations, retrySummary, runnerSeconds, runnerWorkers, testTitles } from './e2eShard'

const report = (results: { status: string; duration: number }[]) => ({
  suites: [
    {
      title: 'battle.spec.ts',
      file: 'battle.spec.ts',
      specs: [{ title: 'opens a battle', tests: [{ results }] }],
      suites: [{ title: 'a phone', file: 'battle.spec.ts', specs: [{ title: 'scores a round', tests: [{ results }] }] }],
    },
  ],
})

it('names a test by its file, describe blocks and title', () => {
  expect(testTitles(report([]))).toEqual(['battle.spec.ts › opens a battle', 'battle.spec.ts › a phone › scores a round'])
})

it('records a passing test in seconds', () => {
  expect(recordedDurations(report([{ status: 'passed', duration: 12_345 }]))['battle.spec.ts › opens a battle']).toBe(12.3)
})

it('records nothing for a test that timed out', () => {
  expect(recordedDurations(report([{ status: 'timedOut', duration: 120_000 }]))).toEqual({})
})

it('lists recovered and exhausted retries without listing first-attempt passes', () => {
  const attempt = (status: string) => ({ status, duration: 1 })
  const input = {
    suites: [
      {
        title: 'battle.spec.ts',
        file: 'battle.spec.ts',
        specs: [
          { title: 'recovers', tests: [{ status: 'flaky', results: [attempt('timedOut'), attempt('passed')] }] },
          { title: 'fails again', tests: [{ status: 'unexpected', results: [attempt('failed'), attempt('failed')] }] },
          { title: 'passes once', tests: [{ status: 'expected', results: [attempt('passed')] }] },
        ],
      },
    ],
  }
  expect(retrySummary(input)).toEqual([
    'Flaky | battle.spec.ts › recovers | timedOut → passed',
    'Retried | battle.spec.ts › fails again | failed → failed',
  ])
})

it('weighs a test by its median across runs', () => {
  const runs = [10_000, 30_000, 12_000].map((duration) => report([{ status: 'passed', duration }]))

  expect(medianDurations(runs)['battle.spec.ts › opens a battle']).toBe(12)
})

const full = runnerSeconds * runnerWorkers

it('keeps the two longest tests on different runners', () => {
  const durations = { a: full, b: 1, c: 1, d: full - 1, e: 1 }

  expect(planShards(Object.keys(durations), durations, 2)[0]).toEqual(['a', 'c'])
})

it('weighs an unrecorded test as the median', () => {
  const durations = { a: full, b: full, c: 1 }

  expect(planShards(['a', 'b', 'c', 'new'], durations, 2)[1]).toEqual(['b', 'c'])
})

it('starts as many runners as the tests fill', () => {
  const durations = { a: full, b: full, c: full / 2 }

  expect(planShards(Object.keys(durations), durations, 14)).toHaveLength(3)
})

it('starts no more runners than the most allowed', () => {
  const durations = { a: full, b: full, c: full }

  expect(planShards(Object.keys(durations), durations, 2)).toHaveLength(2)
})

it('starts one runner for a single short test', () => {
  expect(planShards(['a'], { a: 1 }, 14)).toEqual([['a']])
})

it('gives every test to exactly one runner', () => {
  const titles = Array.from({ length: 11 }, (_, index) => `test ${index}`)
  const durations = Object.fromEntries(titles.map((title, index) => [title, full * ((index * 7) % 5)]))

  expect(planShards(titles, durations, 3).flat().toSorted()).toEqual(titles.toSorted())
})
