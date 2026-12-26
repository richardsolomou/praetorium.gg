import { isFetchNetworkFailure } from '../networkErrors'

export class DownloadRefused extends Error {}

/** Never the error's message. */
export function refreshFailureReason(error: unknown) {
  // Chromium's Cache.put rejects with a NetworkError when the connection drops while it reads a part's body.
  if (isFetchNetworkFailure(error) || (error instanceof DOMException && error.name === 'NetworkError')) return 'network'
  if (error instanceof DownloadRefused) return 'refused'
  if (error instanceof DOMException && error.name === 'TimeoutError') return 'timeout'
  if (error instanceof DOMException && error.name === 'QuotaExceededError') return 'storage'
  return 'error'
}

/** A `DOMException` name or the like, which says what failed without the message. */
export function failureName(error: unknown) {
  const name = typeof error === 'object' && error !== null ? (error as { name?: unknown }).name : undefined
  return typeof name === 'string' && /^[A-Za-z]{1,64}$/.test(name) ? name : 'other'
}
