import { expect, it } from 'vitest'
import { completeSteps, type Steps } from '../shared/steps'
import { startupTimings } from './startupTimings'

function timings(enabled = true) {
  const clock = { now: 1_000 }
  const lines: string[] = []
  return { clock, lines, ...startupTimings({ enabled, now: () => clock.now, print: (line) => lines.push(line) }) }
}

it('prints what a stage built in turns held the thread for, apart from what ran between them', () => {
  const timed = timings()
  const { clock, lines } = timed
  function* build(): Steps<string> {
    clock.now += 40
    yield
    clock.now += 2
    return 'built'
  }
  const running = timed.steps('pickers', build())
  running.next()
  clock.now += 500

  expect([completeSteps(running), lines]).toEqual([
    'built',
    ['Node startup: pickers took 542ms, 42ms of it working, from 1000ms to 1542ms'],
  ])
})

it('prints a stage that failed, and nothing once the server has answered ready', async () => {
  const { clock, lines, time, finish } = timings()
  const failing = time('played armies', async () => {
    clock.now += 300
    throw new Error('no database')
  })
  await expect(failing).rejects.toThrow('no database')
  finish()
  await time('played armies', () => 'a catalogue swap warms again')

  expect(lines).toEqual(['Node startup: played armies took 300ms, from 1000ms to 1300ms'])
})
