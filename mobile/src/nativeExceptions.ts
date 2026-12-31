type Details = Record<string, string | boolean | null>

/** An error whose code tells it apart from others of the same operation, as Expo's own errors have. */
export const codedError = (message: string, code: string | number) => Object.assign(new Error(message), { code })

/**
 * The error and properties to report for a failed operation. PostHog's own grouping goes by the stack, which here is only
 * the bundle's, so failures with nothing in common shared an issue. The message can name a device or address, so the
 * operation and the error's code name the group.
 */
export function nativeException(operation: string, cause?: unknown, details?: Details) {
  const error = cause instanceof Error ? cause : new Error(`Praetorium ${operation.replaceAll('_', ' ')} failed`, { cause })
  const code = (error as { code?: unknown }).code
  const grouped = typeof code === 'string' || typeof code === 'number' ? `${operation}:${code}` : operation
  return { error, properties: { $exception_fingerprint: `native:${grouped}`, ...details, operation } }
}
