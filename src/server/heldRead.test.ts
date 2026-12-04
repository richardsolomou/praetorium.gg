import { expect, it, vi } from 'vitest'
import { HeldRead } from './heldRead'

/** A read that settles only when the test says, and a clock the test moves. */
function setup() {
  let now = 0
  const held = new HeldRead<string>(60_000, () => now)
  let finish!: (value: string) => void
  const make = vi.fn(() => new Promise<string>((resolve) => (finish = resolve)))
  return { held, make, finish: (value: string) => finish(value), at: (ms: number) => (now = ms) }
}

it('shares one read in flight with every reader, and answers them all within its minute', async () => {
  const { held, make, finish, at } = setup()
  const first = held.read(make)
  at(30_000)
  const second = held.read(make)
  finish('counts')
  expect({ answers: await Promise.all([first, second]), reads: make.mock.calls.length }).toEqual({
    answers: ['counts', 'counts'],
    reads: 1,
  })
})

it('answers no reader with a read that settles after its minute, and reads afresh for the next', async () => {
  const { held, make, finish, at } = setup()
  const first = held.read(make)
  at(61_000)
  const late = held.read(make)
  finish('expired counts')
  const answers = await Promise.all([first, late])
  const next = held.read(make)
  finish('fresh counts')
  expect({ answers, next: await next, reads: make.mock.calls.length }).toEqual({ answers: [null, null], next: 'fresh counts', reads: 2 })
})
