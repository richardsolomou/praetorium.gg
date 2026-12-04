import { expect, it, vi } from 'vitest'
import { combatFreezeQueue } from './combatFreezeQueue'

it('freezes one battle at a time, never queues the same one twice while it waits, and goes on past a failure', async () => {
  const order: string[] = []
  let release!: () => void
  const freeze = vi.fn(async (battleId: string) => {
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
  expect(freeze).toHaveBeenCalledTimes(3)
})
