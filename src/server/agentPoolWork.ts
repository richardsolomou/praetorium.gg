/** Agents send several heavy calls at once when comparing units or lists, so a few wait their turn before any is refused. */
const AGENT_WORK_WAITING = 4

/**
 * `acquire` resolves false once `maxWaiting` callers already queue, and `release` hands the slot straight to the next
 * in arrival order.
 */
export function workSlots(running: number, maxWaiting = AGENT_WORK_WAITING) {
  let active = 0
  const waiting: (() => void)[] = []
  const acquire = async () => {
    if (active < running && !waiting.length) {
      active++
      return true
    }
    if (waiting.length >= maxWaiting) return false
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
 * Deadlines are `performance.now()` times: `acquire` resolves to the whole milliseconds the work may run, or null when
 * the queue is full or under `shortestMs` would be left, and a waiter's own timer turns it away so a slot released late
 * never makes a caller answer past its deadline.
 */
export function deadlineWorkSlots({ running, queued, longestMs, shortestMs }: DeadlineWork) {
  let active = 0
  const waiting = new Set<{ deadline: number; start: (ms: number | null) => void }>()
  // Whole milliseconds, as an abort timeout refuses a fraction and the work would then never release its slot.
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

// Each anonymous roster-wide run keeps calculation workers of its own busy, so this cap stops them crowding out the
// site's simulator.
const poolSlots = workSlots(2)

export async function agentPoolWork<T>(work: () => Promise<T>): Promise<T | null> {
  if (!(await poolSlots.acquire())) return null
  try {
    return await work()
  } finally {
    poolSlots.release()
  }
}
