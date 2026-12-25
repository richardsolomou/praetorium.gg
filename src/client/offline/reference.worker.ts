import '../polyfills'
import { MAX_REFERENCE_PART_BYTES, queryIndex } from '../../contracts/offlineReference'
import { RecentlyUsed } from '../../core/collections'
import { savedAnswer } from '../../shared/vsDataParts'
import { readPart } from './referenceStore'

/** `asset` is absolute, because an inline worker resolves relative addresses against its `blob:` URL. */
export type ReferenceWorkerRequest = { id: number; asset: string; key: string; network: boolean; part?: string }
export type ReferenceWorkerAnswer = { id: number; value?: unknown; error?: string }

/** Parts decoded last; pages read a handful at a time. */
const parts = new RecentlyUsed<string, Promise<Map<string, unknown>>>(6)

function part(asset: string, network: boolean) {
  const held = parts.get(asset)
  if (held) return held
  const decoded = readPart(asset, MAX_REFERENCE_PART_BYTES, network).then(queryIndex)
  decoded.catch(() => parts.get(asset) === decoded && parts.delete(asset))
  parts.set(asset, decoded)
  return decoded
}

self.onmessage = ({ data: { id, asset, key, network, part: ofUnits } }: MessageEvent<ReferenceWorkerRequest>) => {
  part(asset, network).then(
    (index) => self.postMessage({ id, value: savedAnswer(index.get(key), ofUnits) } satisfies ReferenceWorkerAnswer),
    (error: unknown) =>
      self.postMessage({ id, error: error instanceof Error ? error.message : String(error) } satisfies ReferenceWorkerAnswer),
  )
}
