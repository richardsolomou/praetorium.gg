/**
 * TanStack Start serialises `requireUser`'s 401 `Response` into a plain `Error` holding its body, so this message, not the
 * status, is all a browser has to recognise it by.
 */
export const SIGN_IN_REQUIRED = 'sign in first'

/**
 * A lapsed session is an ordinary answer, kept out of error tracking; it is a `Response` on the server and a flattened
 * `Error` by the time it reaches the browser.
 */
export function isSignedOut(error: unknown): boolean {
  if (error instanceof Response) return error.status === 401
  if (typeof error !== 'object' || error === null) return false
  return (error as { message?: unknown }).message === SIGN_IN_REQUIRED
}
