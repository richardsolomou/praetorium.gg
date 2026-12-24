import type { Steps } from '../shared/steps'

/**
 * Prints how long each stage of a start took and when it ran, until the server has first answered ready, so a slow
 * start shows where its time went. Stages overlap: one prints how long it held the thread when that is known, else only
 * how long it lasted. A preview or a development server starts the same way but prints nothing outside production mode.
 */
export function startupTimings({
  enabled = process.env.NODE_ENV === 'production' && !process.env.VITEST,
  now = () => performance.now(),
  print = (line: string) => console.error(line),
} = {}) {
  let open = enabled
  const report = (stage: string, from: number, busy?: number) => {
    if (!open) return
    const to = now()
    const held = busy === undefined ? '' : `, ${Math.round(busy)}ms of it working`
    print(`Node startup: ${stage} took ${Math.round(to - from)}ms${held}, from ${Math.round(from)}ms to ${Math.round(to)}ms`)
  }
  return {
    /** A stage that holds the thread from start to end. */
    held: <T>(stage: string, work: () => T): T => {
      const from = now()
      const result = work()
      report(stage, from, now() - from)
      return result
    },
    time: async <T>(stage: string, work: () => T | Promise<T>): Promise<T> => {
      const from = now()
      try {
        return await work()
      } finally {
        report(stage, from)
      }
    },
    steps: function* <T>(stage: string, steps: Steps<T>): Steps<T> {
      const from = now()
      let busy = 0
      for (;;) {
        const resumed = now()
        const step = steps.next()
        busy += now() - resumed
        if (step.done) {
          report(stage, from, busy)
          return step.value
        }
        yield
      }
    },
    finish: () => {
      open = false
    },
  }
}

export const startup = startupTimings()
