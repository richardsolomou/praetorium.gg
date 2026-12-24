import path from 'node:path'
import { Worker } from 'node:worker_threads'
import type { PreviewCard } from '../contracts/linkPreview'
import { notFound } from './notFound'
import { previewDrawer } from './previewDrawer'

/** Renders at once, and renders waiting behind them, before a request is turned away. */
const RENDERS_AT_ONCE = 2
const RENDERS_WAITING = 16

const drawInWorker = previewDrawer(
  () =>
    new Worker(path.resolve(process.env.LOCAL_BUILD_DIR ?? '.output', 'server/preview-image-worker.mjs'), {
      resourceLimits: { maxOldGenerationSizeMb: 128 },
    }),
)

/** Only the built worker holds the fonts and WebAssembly the picture is drawn with, so development and tests draw in process. */
const draw = async (card: PreviewCard): Promise<Uint8Array<ArrayBuffer>> =>
  process.env.NODE_ENV === 'production' ? drawInWorker(card) : (await import('./previewImage')).renderPreview(card)

let running = 0
const waiting: (() => void)[] = []

/** Hands a finished render's slot straight to the next one waiting, so a new arrival cannot slip in between. */
function release() {
  const next = waiting.shift()
  if (next) next()
  else running -= 1
}

/**
 * Whether a render may start, waiting for a slot while all of them are busy.
 *
 * A crawler unfurling a busy channel can ask for many at once, and one worker draws them in turn, so the work is bounded
 * rather than left to pile up.
 */
async function slot() {
  if (running < RENDERS_AT_ONCE) {
    running += 1
    return true
  }
  if (waiting.length >= RENDERS_WAITING) return false
  await new Promise<void>((resolve) => waiting.push(resolve))
  return true
}

/**
 * The response for one preview image.
 *
 * `load` answers null for anything a reader without an account may not see, which is
 * the same 404 as a link to nothing: a preview never says more than the page would.
 * Revocable player content uses a zero max age so every request rechecks publication.
 */
export async function previewResponse(load: () => Promise<{ card: PreviewCard; maxAge: number } | null>) {
  if (!(await slot())) return new Response('Busy', { status: 503, headers: { 'Cache-Control': 'no-store', 'Retry-After': '5' } })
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
    release()
  }
}
