type Details = Record<string, string | boolean | null>

/** An error whose code tells it apart from others of the same operation, as Expo's own errors have. */
export const codedError = (message: string, code: string | number) => Object.assign(new Error(message), { code })

/**
 * Codes that only say the phone could not reach the network. Android's web view has no host, connect, read or timeout
 * (-2, -6, -7, -8), and its -1 stays out because it holds every failure it has no name for. The -10xx ones are iOS's
 * `NSURLError`, without its certificate failures.
 */
const LOST_CONNECTION = new Set<unknown>([
  ...[-2, -6, -7, -8],
  ...[-1001, -1003, -1004, -1005, -1006, -1009, -1018, -1019, -1020],
  'ERR_NOTIFICATIONS_NETWORK_ERROR',
])

/**
 * The error and properties to report for a failed operation, or null for a lost connection, which is no fault of the
 * app's. PostHog's own grouping goes by the stack, which here is only the bundle's, so failures with nothing in common
 * shared an issue. The message can name a device or address, so the operation and the error's code name the group.
 */
export function nativeException(operation: string, cause?: unknown, details?: Details) {
  const error = cause instanceof Error ? cause : new Error(`Praetorium ${operation.replaceAll('_', ' ')} failed`, { cause })
  const code = (error as { code?: unknown }).code
  if (LOST_CONNECTION.has(code)) return null
  const grouped = typeof code === 'string' || typeof code === 'number' ? `${operation}:${code}` : operation
  return { error, properties: { $exception_fingerprint: `native:${grouped}`, ...details, operation } }
}
