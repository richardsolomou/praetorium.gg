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

it('answers a burst of loadout searches within the minute by sharing the time left, and turns away only past what fits', async () => {
  vi.useFakeTimers({ now: 0 })
  try {
    const slots = timedWorkSlots({ running: 2, longestMs: 20_000, shortestMs: 5_000, answerMs: 60_000 })
    // Each search uses all the time it is given, as a large unit's search does.
    const search = async () => {
      const ms = await slots.acquire()
      if (ms === null) return null
      await new Promise((resolve) => setTimeout(resolve, ms))
      slots.release()
      return { ms, answeredAt: Date.now() }
    }
    const burst = Array.from({ length: 18 }, search)
    const refused = await search()
    await vi.runAllTimersAsync()
    const answered = await Promise.all(burst)
    expect(refused).toBeNull()
    expect(answered.slice(0, 2).map((answer) => answer?.ms)).toEqual([20_000, 20_000])
    expect(answered.every((answer) => answer && answer.ms >= 5_000 && answer.answeredAt <= 60_000)).toBe(true)
  } finally {
    vi.useRealTimers()
  }
})
