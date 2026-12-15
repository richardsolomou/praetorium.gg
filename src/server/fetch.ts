import pRetry from 'p-retry'
import { requestOutcome } from '../adapters/posthog'
import { countServerMetric, withServerSpan } from './serverTelemetry'

const RETRYABLE_STATUS = new Set([408, 429])

export type FetchRetryOptions = {
  timeoutMs?: number
  minTimeoutMs?: number
  /** Runs before every attempt, retries included; what it throws ends the request with that error. */
  beforeAttempt?: () => void
  /** Hands a 429 back instead of retrying it, for a caller that waits as long as the answer asks. */
  returnRateLimits?: boolean
}

class RetryableResponseError extends Error {
  constructor(readonly status: number) {
    super(`request answered ${status}`)
  }
}

/** A bounded request policy shared by every community-data download. */
export function fetchWithRetry(
  input: string | URL,
  init: RequestInit = {},
  { timeoutMs = 15_000, minTimeoutMs = 250, beforeAttempt, returnRateLimits = false }: FetchRetryOptions = {},
): Promise<Response> {
  const upstream = new URL(input).host
  return withServerSpan(`upstream.${upstream}`, () =>
    pRetry(
      async () => {
        beforeAttempt?.()
        const timeout = AbortSignal.timeout(timeoutMs)
        const signal = init.signal ? AbortSignal.any([init.signal, timeout]) : timeout
        const response = await fetch(input, { ...init, signal }).catch((error: unknown) => {
          countServerMetric('external_request.requests', { upstream, ...requestOutcome() })
          throw error
        })
        countServerMetric('external_request.requests', { upstream, ...requestOutcome(response.status) })
        if (returnRateLimits && response.status === 429) return response
        if (RETRYABLE_STATUS.has(response.status) || response.status >= 500) {
          await response.body?.cancel()
          throw new RetryableResponseError(response.status)
        }
        return response
      },
      {
        // The caller's signal also ends the wait between attempts, and stops any further one.
        signal: init.signal ?? undefined,
        retries: 2,
        minTimeout: minTimeoutMs,
        factor: 2,
        shouldRetry: ({ error }) => error instanceof RetryableResponseError || error instanceof TypeError || error.name === 'TimeoutError',
      },
    ),
  )
}
