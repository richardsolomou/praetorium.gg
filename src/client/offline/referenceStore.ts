import { decodeReferencePart, isOfflineReferenceData, referenceAssets, type OfflineReferenceData } from '../../contracts/offlineReference'
import { withTimeout } from '../abortSignals'
import { DownloadRefused, refreshFailureReason } from './downloadFailure'

const REFERENCE_CACHE = 'praetorium-reference-v3'
/** The single-file download of earlier releases, deleted once a download replaces it. */
const LEGACY_REFERENCE_CACHE = 'praetorium-reference-v2'
const SAVED_APPLICATION = '/offline-reference.html'
const SAVED_RECORD = '/offline-reference.json'

const openStore = () => caches.open(REFERENCE_CACHE)

async function gunzippedText(response: Response, limit: number) {
  const reader = response.body!.pipeThrough(new DecompressionStream('gzip')).pipeThrough(new TextDecoderStream()).getReader()
  let text = ''
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) return text
      text += value
      if (text.length > limit) throw new Error('A downloaded part exceeds its size limit')
    }
  } finally {
    await reader.cancel().catch(() => {})
  }
}

/**
 * A part missing here, such as one another tab has replaced, is read from the service when `network` allows; parts
 * never change at an address, and `limit` is in characters of JSON.
 */
export async function readPart(asset: string, limit: number, network: boolean): Promise<unknown> {
  const store = await openStore()
  const stored = await store.match(asset, { ignoreVary: true })
  if (stored)
    try {
      return decodeReferencePart(await gunzippedText(stored, limit))
    } catch (error) {
      // A damaged part is deleted, so the next download stores it again.
      await store.delete(asset)
      if (!network) throw error
    }
  const response = network ? await fetch(asset, { credentials: 'omit', signal: AbortSignal.timeout(60_000) }) : null
  if (!response?.ok || !response.body) throw new Error('This part of the download is unavailable')
  return decodeReferencePart(await gunzippedText(response, limit))
}

/** A phone's signal often drops for a moment, and giving up on one part ends the whole download. */
const RETRY_AFTER_MS = [2_000, 8_000]

/** Stored as its compressed response, without decoding it. */
export async function storePart(asset: string, signal: AbortSignal) {
  const store = await openStore()
  // `keys` rather than `match`: WebKit copies a matched response's whole body into the page's process.
  if ((await store.keys(asset, { ignoreVary: true })).length) return
  for (let attempt = 0; ; attempt += 1) {
    try {
      const response = await fetch(asset, { credentials: 'omit', signal: withTimeout(signal, 60_000) })
      if (!response.ok) throw new DownloadRefused('The reference download is unavailable')
      return await store.put(asset, response)
    } catch (error) {
      const wait = RETRY_AFTER_MS[attempt]
      if (wait === undefined || refreshFailureReason(error) !== 'network') throw error
      await new Promise((resolve) => setTimeout(resolve, wait))
      signal.throwIfAborted()
    }
  }
}

export async function savedReference(): Promise<OfflineReferenceData | null> {
  const response = await (await openStore()).match(SAVED_RECORD)
  const value: unknown = await response?.json().catch(() => null)
  return isOfflineReferenceData(value) ? value : null
}

const savedAssets = (data: OfflineReferenceData) => [
  ...referenceAssets({ ...data.download, construction: { ...data.download.construction, editions: {} } }),
  ...data.editions.map((id) => data.download.construction.editions[id]!),
]

/** A damaged part or another tab's save can undo a complete download. */
export async function storesEvery(data: OfflineReferenceData) {
  // `keys` rather than `match`, which would copy every body into the page in WebKit.
  const stored = new Set((await (await openStore()).keys()).map((request) => request.url))
  return savedAssets(data).every((path) => stored.has(new URL(path, location.href).href))
}

/** Keeps the parts of the download it replaces, which another open tab may still be reading, and deletes the rest. */
export async function saveReference(data: OfflineReferenceData, application: string | null) {
  const store = await openStore()
  const replaced = await savedReference()
  if (application !== null)
    await store.put(SAVED_APPLICATION, new Response(application, { headers: { 'Content-Type': 'text/html; charset=utf-8' } }))
  await store.put(SAVED_RECORD, new Response(JSON.stringify(data), { headers: { 'Content-Type': 'application/json' } }))
  const kept = new Set(
    [...savedAssets(data), ...(replaced ? savedAssets(replaced) : []), SAVED_APPLICATION, SAVED_RECORD].map(
      (path) => new URL(path, location.href).href,
    ),
  )
  for (const request of await store.keys()) if (!kept.has(request.url)) await store.delete(request)
  await caches.delete(LEGACY_REFERENCE_CACHE)
}
