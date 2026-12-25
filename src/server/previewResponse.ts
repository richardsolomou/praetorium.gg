import path from 'node:path'
import { Worker } from 'node:worker_threads'
import type { PreviewCard } from '../contracts/linkPreview'
import { workSlots } from './agentPoolWork'
import { notFound } from './notFound'
import { previewDrawer } from './previewDrawer'

/**
 * A crawler unfurling a busy channel can ask for many at once and one worker draws them in turn, so 2 run and 16 wait
 * before a request is turned away.
 */
const renderSlots = workSlots(2, 16)

const drawInWorker = previewDrawer(
  () =>
    new Worker(path.resolve(process.env.LOCAL_BUILD_DIR ?? '.output', 'server/preview-image-worker.mjs'), {
      resourceLimits: { maxOldGenerationSizeMb: 128 },
    }),
)

/** Only the built worker holds the fonts and WebAssembly, so development and tests draw in process. */
const draw = async (card: PreviewCard): Promise<Uint8Array<ArrayBuffer>> =>
  process.env.NODE_ENV === 'production' ? drawInWorker(card) : (await import('./previewImage')).renderPreview(card)

/**
 * `load` answers null, the same 404 as a link to nothing, for anything a signed-out reader may not see; revocable
 * player content uses a zero max age so every request rechecks publication.
 */
export async function previewResponse(load: () => Promise<{ card: PreviewCard; maxAge: number } | null>) {
  if (!(await renderSlots.acquire()))
    return new Response('Busy', { status: 503, headers: { 'Cache-Control': 'no-store', 'Retry-After': '5' } })
  try {
    const found = await load()
    if (!found) return notFound()
    const png = await draw(found.card)
    return new Response(png, {
      headers: {
        'Cache-Control': found.maxAge === 0 ? 'no-store' : `public, max-age=${found.maxAge}`,
        'Content-Type': 'image/png',
        'Content-Length': String(png.byteLength),
      },
    })
  } finally {
    renderSlots.release()
  }
}
