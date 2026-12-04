/** Agents send several heavy calls at once when comparing units or lists, so a few wait their turn before any is refused. */
const MAX_WAITING = 4

/**
 * Lets `running` pieces of work run at once and queues up to four more in arrival order; `acquire` resolves false when
 * the queue is full too, and `release` hands the slot straight to the next waiting caller.
 */
export function workSlots(running: number) {
  let active = 0
  const waiting: (() => void)[] = []
  const acquire = async () => {
    if (active < running && !waiting.length) {
      active++
      return true
    }
    if (waiting.length >= MAX_WAITING) return false
    await new Promise<void>((resolve) => waiting.push(resolve))
    return true
  }
  const release = () => {
    const next = waiting.shift()
    if (next) next()
    else active--
  }
  return { acquire, release }
}

type DeadlineWork = { running: number; queued: number; longestMs: number; shortestMs: number }

/**
 * Lets `running` time-limited pieces of work run at once and queues up to `queued` more in arrival order, each until its
 * caller's deadline, a `performance.now()` time. `acquire` resolves to the whole milliseconds the work may run, the time left before the deadline
 * and at most `longestMs`, or to null when the queue is full or less than `shortestMs` would be left. A waiter's own
 * timer turns it away, so a slot released late never makes a caller answer past its deadline.
 */
export function deadlineWorkSlots({ running, queued, longestMs, shortestMs }: DeadlineWork) {
  let active = 0
  const waiting = new Set<{ deadline: number; start: (ms: number | null) => void }>()
  // Whole milliseconds, as an abort timeout refuses a fraction and the work would then never release its slot.
  // Deadlines are on the monotonic clock, so a wall-clock adjustment never stretches a search past one.
  const timeLeft = (deadline: number) => Math.floor(Math.min(longestMs, deadline - performance.now()))
  const acquire = async (deadline: number): Promise<number | null> => {
    const left = timeLeft(deadline)
    if (left < shortestMs) return null
    if (active < running && !waiting.size) {
      active++
      return left
    }
    if (waiting.size >= queued) return null
    return new Promise((resolve) => {
      const waiter = {
        deadline,
        start: (ms: number | null) => {
          clearTimeout(expiry)
          waiting.delete(waiter)
          resolve(ms)
        },
      }
      // Rounded up, as Node truncates a timer's delay and would turn the waiter away a moment early.
      const expiry = setTimeout(() => waiter.start(null), Math.ceil(deadline - shortestMs - performance.now()))
      waiting.add(waiter)
    })
  }
  const release = () => {
    for (const waiter of waiting) {
      const ms = timeLeft(waiter.deadline)
      if (ms >= shortestMs) return waiter.start(ms)
      waiter.start(null)
    }
    active--
  }
  return { acquire, release }
}

// Anonymous agents share the calculation workers with the site's simulator and grades; this caps how many of their
// roster-wide runs hold the pool at once, so they can never fill its queue ahead of the site.
const poolSlots = workSlots(2)

/** Runs roster-wide agent work on the calculation pool, or returns null while too many already run or wait. */
export async function agentPoolWork<T>(work: () => Promise<T>): Promise<T | null> {
  if (!(await poolSlots.acquire())) return null
  try {
    return await work()
  } finally {
    poolSlots.release()
  }
}
