import { setTimeout as delay } from 'node:timers/promises'
import { reportServerFailure } from './serverTelemetry'
import { trackWork } from './workInFlight'

/** How long the server only answers requests before each job after the first. */
const PAUSE_MS = 2_000
/** How long a job holds back the ones behind it; it goes on beside them after that. */
const MOST_MS = 60_000

/**
 * Runs what a server has to catch up on once it is ready, one job after another in the order given. Each gives way to
 * requests between its own steps, but a request waits a step of every job running, so all of them starting together held
 * up the first presses after each deploy. A job that fails is reported as `<name>_failed`, and neither that nor one that hangs stops the
 * next. The timers run without any request coming in.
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
        // Before the job's own time starts: a start can take minutes to be ready, and jobs let go by the limit meanwhile
        // would all begin together once it is.
        await ready()
      } catch (error) {
        return failed(error)
      }
      await Promise.race([trackWork(name, async () => work()).catch(failed), pause(MOST_MS)])
    }
    last = start()
  }
}
