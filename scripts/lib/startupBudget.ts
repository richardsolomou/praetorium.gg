/**
 * Covers the first catalogue's download, compile and build. Swarm counts from container start, so the server's waits share one
 * deadline from process start.
 */
export const STARTUP_BUDGET_MS = 30 * 60_000

/** `AbortSignal.timeout` requires whole milliseconds. */
export function startupRemainingMs(elapsed = performance.now()) {
  return Math.max(0, Math.floor(STARTUP_BUDGET_MS - elapsed))
}
