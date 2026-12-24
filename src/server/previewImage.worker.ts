import { parentPort } from 'node:worker_threads'
import type { PreviewDrawing, PreviewDrawn } from './previewDrawer'
import { renderPreview } from './previewImage'

const answer = (drawn: PreviewDrawn) => parentPort!.postMessage(drawn)

parentPort!.on('message', async ({ id, card }: PreviewDrawing) => {
  try {
    answer({ id, png: await renderPreview(card) })
  } catch (error) {
    answer({ id, error })
  }
})
