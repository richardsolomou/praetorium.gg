import { expect, it, vi } from 'vitest'
import { agentPoolWork, deadlineWorkSlots } from './agentPoolWork'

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

/**
 * Sends `length` searches at once, each due 25 seconds later. A search runs for `runMs` or all the time it is given, as a
 * large unit's does, and holds its slot `exitMs` longer while its worker exits.
 */
async function searchBurst(length: number, { runMs = Infinity, exitMs = 0 } = {}) {
  vi.useFakeTimers({ now: 0 })
  try {
    const slots = deadlineWorkSlots({ running: 2, queued: 16, longestMs: 20_000, shortestMs: 5_000 })
    const search = async (): Promise<{ refusedAt: number } | { ms: number; repliedAt: number }> => {
      const ms = await slots.acquire(25_000)
      if (ms === null) return { refusedAt: performance.now() }
      // The search's own abort timeout, which refuses a delay that is not whole milliseconds.
      AbortSignal.timeout(ms)
      await new Promise((resolve) => setTimeout(resolve, Math.min(ms, runMs)))
      await new Promise((resolve) => setTimeout(resolve, exitMs))
      slots.release()
      return { ms, repliedAt: performance.now() }
    }
    const burst = Array.from({ length }, search)
    await vi.runAllTimersAsync()
    return await Promise.all(burst)
  } finally {
    vi.useRealTimers()
  }
}

it('answers up to 18 quick loadout searches sent at once in turn, and turns away the one past the queue at once', async () => {
  const answers = await searchBurst(19, { runMs: 700 })
  expect(answers.pop()).toEqual({ refusedAt: 0 })
  expect(answers.every((answer) => 'repliedAt' in answer && answer.repliedAt <= 25_000)).toBe(true)
})

it('ends every search by its deadline, and turns away in time those that cannot start, even when slots free late', async () => {
  const answers = await searchBurst(9, { runMs: 12_000, exitMs: 50 })
  const ran = answers.filter((answer) => 'repliedAt' in answer)
  expect(ran.map((answer) => answer.ms)).toEqual([20_000, 20_000, 12_950, 12_950])
  // Each search ends by its deadline; only the worker's own exit comes after it.
  expect(ran.every((answer) => answer.repliedAt <= 25_000 + 50)).toBe(true)
  expect(answers.filter((answer) => 'refusedAt' in answer)).toEqual(Array.from({ length: 5 }, () => ({ refusedAt: 20_000 })))
})
