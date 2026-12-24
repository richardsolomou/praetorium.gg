import type { Worker } from 'node:worker_threads'
import type { PreviewCard } from '../contracts/linkPreview'

export type PreviewDrawing = { id: number; card: PreviewCard }
export type PreviewDrawn = { id: number; png: Uint8Array<ArrayBuffer> } | { id: number; error: unknown }

/** Past this a drawing is stuck, since the largest takes about a second. */
const DRAWING_MS = 15_000

/**
 * Draws preview images in one worker, started with the first: a picture takes up to a second of its thread, which on the
 * server's own would hold every other request. A worker that stops, or is stopped for taking too long, fails the drawings
 * it held, and the next drawing starts another.
 */
export function previewDrawer(start: () => Worker, timeoutMs = DRAWING_MS) {
  type Held = Map<number, { resolve: (png: Uint8Array<ArrayBuffer>) => void; reject: (error: unknown) => void }>
  let current: { worker: Worker; held: Held } | undefined
  let drawings = 0
  const begin = () => {
    const worker = start()
    const held: Held = new Map()
    // An idle worker never keeps the server from stopping; a request waiting on one does.
    worker.unref()
    const fail = (error: unknown) => {
      if (current?.worker === worker) current = undefined
      for (const { reject } of held.values()) reject(error)
      held.clear()
    }
    worker.on('message', (drawn: PreviewDrawn) => {
      const drawing = held.get(drawn.id)
      if ('png' in drawn) drawing?.resolve(drawn.png)
      else drawing?.reject(drawn.error)
    })
    worker.on('error', fail)
    worker.on('exit', () => fail(new Error('The preview worker stopped.')))
    return { worker, held }
  }
  return (card: PreviewCard) =>
    new Promise<Uint8Array<ArrayBuffer>>((resolve, reject) => {
      const { worker, held } = (current ??= begin())
      const id = drawings++
      const timer = setTimeout(() => void worker.terminate(), timeoutMs)
      const settle =
        <T>(answer: (value: T) => void) =>
        (value: T) => {
          clearTimeout(timer)
          held.delete(id)
          answer(value)
        }
      held.set(id, { resolve: settle(resolve), reject: settle(reject) })
      worker.postMessage({ id, card } satisfies PreviewDrawing)
    })
}
