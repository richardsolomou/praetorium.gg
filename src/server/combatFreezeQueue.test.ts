import { expect, it, vi } from 'vitest'
import { ANSWER_FIRST_MS, combatFreezeQueue, SWEEP_PAGE, sweepPendingFreezes } from './combatFreezeQueue'

it('freezes one battle at a time, never queues the same one twice while it waits, and goes on past a failure', async () => {
  const order: string[] = []
  let release!: () => void
  const freeze = vi.fn(async (battleId: string, _rosterSeq?: number) => {
    order.push(`start ${battleId}`)
    if (battleId === 'first') await new Promise<void>((resolve) => (release = resolve))
    if (battleId === 'failing') throw new Error('freeze failed')
    order.push(`end ${battleId}`)
  })
  vi.spyOn(console, 'error').mockImplementation(() => {})
  const queue = combatFreezeQueue(freeze)
  queue('first')
  queue('failing')
  queue('second', 4)
  queue('second', 4)
  await vi.waitFor(() => expect(order).toEqual(['start first']))
  release()
  await vi.waitFor(() => expect(order).toEqual(['start first', 'end first', 'start failing', 'start second', 'end second']))
  expect(freeze.mock.calls.map(([battleId, rosterSeq]) => [battleId, rosterSeq])).toEqual([
    ['first', undefined],
    ['failing', undefined],
    ['second', 4],
  ])
})

it('starts an army’s freeze only once the player who chose it has had time to be answered', async () => {
  vi.useFakeTimers()
  const freeze = vi.fn(async () => {})
  const queue = combatFreezeQueue(freeze)
  queue('battle', 2)
  queue('battle', 3)
  await vi.advanceTimersByTimeAsync(ANSWER_FIRST_MS - 1)
  expect(freeze).not.toHaveBeenCalled()
  // Both were chosen together, so the second owes no wait of its own.
  await vi.advanceTimersByTimeAsync(1)
  expect(freeze).toHaveBeenCalledTimes(2)
  vi.useRealTimers()
})

it('finishes what waits when the server is told to stop, without its rests, and stops waiting at the deadline', async () => {
  const frozen: string[] = []
  const hurried: boolean[] = []
  const queue = combatFreezeQueue(async (battleId, _rosterSeq, stopping) => {
    hurried.push(stopping.aborted)
    if (battleId === 'stuck') await new Promise(() => {})
    await Promise.resolve()
    frozen.push(battleId)
  })
  // No timer runs out here, so it settles because the freezes have, not at its deadline.
  vi.useFakeTimers()
  queue('first')
  queue('second')
  await queue.shutdown(1_000)
  expect(frozen).toEqual(['first', 'second'])
  expect(hurried).toEqual([true, true])

  queue('stuck')
  const stopped = queue.shutdown(1_000)
  await vi.advanceTimersByTimeAsync(1_000)
  await expect(stopped).resolves.toBeUndefined()
  vi.useRealTimers()
})

it('queues every pending freeze by its own key, a page at a time after the last key of the page before', async () => {
  const rows = Array.from({ length: SWEEP_PAGE + 1 }, (_, index) => {
    const battleId = `battle-${String(Math.floor(index / 2)).padStart(4, '0')}`
    return { key: JSON.stringify([battleId, (index % 2) + 1]), battleId, rosterSeq: (index % 2) + 1 }
  })
  const pendingCombatFreezes = vi.fn(async ({ after, limit }: { after: string; limit: number }) =>
    rows.filter((row) => row.key > after).slice(0, limit),
  )
  const freezeLater = vi.fn()
  await sweepPendingFreezes({ pendingCombatFreezes }, freezeLater)
  expect({
    pages: pendingCombatFreezes.mock.calls.map(([page]) => page.after),
    queued: freezeLater.mock.calls,
  }).toEqual({
    pages: ['', rows[SWEEP_PAGE - 1]!.key],
    queued: rows.map((row) => [row.battleId, row.rosterSeq]),
  })
})
