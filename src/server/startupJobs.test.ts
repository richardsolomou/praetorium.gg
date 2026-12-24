import { expect, it, vi } from 'vitest'
import { startupJobs } from './startupJobs'

/** A pause the test ends itself, so no job waits on real time. */
function pauses() {
  const waiting: { ms: number; end: () => void }[] = []
  const pause = (ms: number) => new Promise<void>((end) => waiting.push({ ms, end }))
  const end = async (ms: number) => {
    await vi.waitFor(() => expect(waiting.some((each) => each.ms === ms)).toBe(true))
    waiting
      .splice(
        waiting.findIndex((each) => each.ms === ms),
        1,
      )[0]!
      .end()
  }
  return { pause, end }
}

it('starts the first job at once when the server is ready, then one at a time, past a failure', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {})
  let answer!: () => void
  const { pause, end } = pauses()
  const atStart = startupJobs(() => new Promise<void>((resolve) => (answer = resolve)), pause)
  const started: string[] = []
  let finish!: () => void
  atStart('ratings', () => {
    started.push('ratings')
    return new Promise<void>((resolve) => (finish = resolve))
  })
  await Promise.resolve()
  expect(started).toEqual([])
  answer()
  await vi.waitFor(() => expect(started).toEqual(['ratings']))

  const ready = startupJobs(async () => {}, pause)
  ready('failing', () => {
    started.push('failing')
    throw new Error('no database')
  })
  ready('prices', () => started.push('prices'))
  await vi.waitFor(() => expect(started).toEqual(['ratings', 'failing']))
  await end(2_000)
  await vi.waitFor(() => expect(started).toEqual(['ratings', 'failing', 'prices']))
  expect(console.error).toHaveBeenCalledWith(expect.objectContaining({ event: 'failing_failed' }))
  finish()
})

it('starts one job at a time however long the server takes to be ready', async () => {
  vi.useFakeTimers()
  try {
    let answer!: () => void
    const ready = new Promise<void>((resolve) => (answer = resolve))
    const atStart = startupJobs(
      () => ready,
      (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
    )
    const started: string[] = []
    for (const name of ['ratings', 'prices', 'reminders'])
      atStart(name, () => {
        started.push(name)
        return new Promise((resolve) => setTimeout(resolve, 5_000))
      })
    await vi.advanceTimersByTimeAsync(5 * 60_000)
    expect(started).toEqual([])
    answer()
    await vi.advanceTimersByTimeAsync(1_000)
    expect(started).toEqual(['ratings'])
    await vi.advanceTimersByTimeAsync(7_000)
    expect(started).toEqual(['ratings', 'prices'])
    await vi.advanceTimersByTimeAsync(7_000)
    expect(started).toEqual(['ratings', 'prices', 'reminders'])
  } finally {
    vi.useRealTimers()
  }
})

it('goes on without a job that hangs', async () => {
  const { pause, end } = pauses()
  const atStart = startupJobs(async () => {}, pause)
  const next = vi.fn()
  atStart('hanging', () => new Promise(() => {}))
  atStart('next', next)
  await end(60_000)
  await end(2_000)
  await vi.waitFor(() => expect(next).toHaveBeenCalledOnce())
})
