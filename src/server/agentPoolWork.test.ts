import { expect, it, vi } from 'vitest'
import { agentPoolWork, timedWorkSlots } from './agentPoolWork'

it('queues roster-wide runs behind the two running, even after one failed, and turns away the one past the queue', async () => {
  let release!: () => void
  const held = new Promise<void>((resolve) => (release = resolve))
  const failed = agentPoolWork(() => Promise.reject(new Error('worker stopped')))
  await expect(failed).rejects.toThrow('worker stopped')
  const runs = ['first', 'second', 'third', 'fourth', 'fifth', 'sixth'].map((name) => agentPoolWork(() => held.then(() => name)))
  const refused = await agentPoolWork(async () => 'seventh')
  release()
  expect([...(await Promise.all(runs)), refused]).toEqual(['first', 'second', 'third', 'fourth', 'fifth', 'sixth', null])
})

/** Sends `length` searches at once, each using all the time it is given as a large unit's search does. */
async function searchBurst(length: number) {
  vi.useFakeTimers({ now: 0 })
  try {
    const slots = timedWorkSlots({ running: 2, longestMs: 20_000, shortestMs: 5_000, answerMs: 60_000 })
    const search = async () => {
      const ms = await slots.acquire()
      if (ms === null) return null
      await new Promise((resolve) => setTimeout(resolve, ms))
      slots.release()
      return { ms, answeredAt: Date.now() }
    }
    const burst = Array.from({ length }, search)
    await vi.runAllTimersAsync()
    return await Promise.all(burst)
  } finally {
    vi.useRealTimers()
  }
}

it('answers a burst of loadout searches within the minute by sharing the time left, and turns away only past what fits', async () => {
  const answered = await searchBurst(19)
  expect(answered.pop()).toBeNull()
  expect(answered.slice(0, 2).map((answer) => answer?.ms)).toEqual([20_000, 20_000])
  expect(answered.every((answer) => answer && answer.ms >= 5_000 && answer.answeredAt <= 60_000)).toBe(true)
})

it('gives each search whole milliseconds, which an abort timeout requires, when the time left does not divide evenly', async () => {
  const answered = await searchBurst(9)
  expect(answered.map((answer) => answer && Number.isInteger(answer.ms) && answer.answeredAt <= 60_000)).toEqual(Array(9).fill(true))
})
