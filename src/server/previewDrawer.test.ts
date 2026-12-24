import { EventEmitter } from 'node:events'
import type { Worker } from 'node:worker_threads'
import { afterEach, expect, it, vi } from 'vitest'
import type { PreviewCard } from '../contracts/linkPreview'
import { previewDrawer } from './previewDrawer'

const card = { kind: 'site', title: 'Praetorium', description: 'Battles' } as PreviewCard
const png = (byte: number) => new Uint8Array([byte])

function setup(timeoutMs?: number) {
  const workers: (EventEmitter & { postMessage: ReturnType<typeof vi.fn> })[] = []
  const draw = previewDrawer(() => {
    const worker = Object.assign(new EventEmitter(), {
      postMessage: vi.fn(),
      unref: vi.fn(),
      terminate: async () => worker.emit('exit', 1),
    })
    workers.push(worker)
    return worker as unknown as Worker
  }, timeoutMs)
  return { workers, draw }
}
afterEach(() => vi.useRealTimers())

it('gives each request the picture drawn for its own card, whichever is answered first', async () => {
  const { workers, draw } = setup()
  const pictures = [draw(card), draw(card)]
  workers[0]!.emit('message', { id: 1, png: png(1) })
  workers[0]!.emit('message', { id: 0, png: png(0) })
  expect(await Promise.all(pictures)).toEqual([png(0), png(1)])
  expect(workers).toHaveLength(1)
})

it('fails only the card that cannot be drawn', async () => {
  const { workers, draw } = setup()
  const pictures = Promise.allSettled([draw(card), draw(card)])
  workers[0]!.emit('message', { id: 0, error: new Error('Unreadable icon') })
  workers[0]!.emit('message', { id: 1, png: png(1) })
  expect((await pictures).map(({ status }) => status)).toEqual(['rejected', 'fulfilled'])
})

it('fails what a crashed worker held and draws the next card in a new one', async () => {
  const { workers, draw } = setup()
  const held = draw(card)
  workers[0]!.emit('error', new Error('out of memory'))
  await expect(held).rejects.toThrow('out of memory')
  const next = draw(card)
  workers[0]!.emit('exit', 1)
  workers[1]!.emit('message', { id: 1, png: png(1) })
  expect(await next).toEqual(png(1))
})

it('stops a worker that never answers, so its request does not wait for good', async () => {
  vi.useFakeTimers()
  const { draw } = setup(1_000)
  const stuck = draw(card).catch((error: Error) => error.message)
  await vi.advanceTimersByTimeAsync(1_000)
  expect(await stuck).toBe('The preview worker stopped.')
})
