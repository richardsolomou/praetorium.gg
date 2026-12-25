import { setTimeout as delay } from 'node:timers/promises'
import { reportServerFailure } from './serverTelemetry'
import { trackWork } from './workInFlight'

/** How long the server only answers requests before each job after the first. */
const PAUSE_MS = 2_000
/** How long a job holds back the ones behind it; it goes on beside them after that. */
const MOST_MS = 60_000

/**
 * One job after another, because a request waits a step of every job running and starting all of them together held up
 * the first presses after each deploy; a job that fails or hangs never stops the next.
 */
export function startupJobs(
  ready: () => Promise<void>,
  pause: (ms: number) => Promise<unknown> = (ms) => delay(ms, undefined, { ref: false }),
) {
  let last: Promise<unknown> | undefined
  return (name: string, work: () => unknown, severity: 'warn' | 'error' = 'error') => {
    const before = last
    const start = async () => {
      if (before) {
        await before
        await pause(PAUSE_MS)
      }
      const failed = (error: unknown) => reportServerFailure({ event: `${name}_failed`, error }, severity)
      try {
        // Before the job's own time starts, or jobs let go by the limit during a slow start would all begin together.
        await ready()
      } catch (error) {
        return failed(error)
      }
      await Promise.race([trackWork(name, async () => work()).catch(failed), pause(MOST_MS)])
    }
    last = start()
  }
}
