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

type TimedWork = { running: number; longestMs: number; shortestMs: number; answerMs: number }

/**
 * Lets `running` time-limited pieces of work run at once and queues the rest in arrival order. `acquire` resolves to the
 * milliseconds the work may run, shared out among the waiting work so each is answered within `answerMs` of arriving,
 * or to null when even `shortestMs` each would not fit; a burst of agent calls is answered instead of refused at a count.
 */
export function timedWorkSlots({ running, longestMs, shortestMs, answerMs }: TimedWork) {
  const capacity = running * Math.floor((answerMs - longestMs) / shortestMs)
  let active = 0
  const waiting: { due: number; start: (ms: number) => void }[] = []
  // Whole milliseconds, as an abort timeout refuses a fraction and the work would then never release its slot.
  const share = (due: number) =>
    Math.floor(Math.min(longestMs, Math.max(shortestMs, (due - Date.now()) / (1 + Math.floor(waiting.length / running)))))
  const acquire = async (): Promise<number | null> => {
    if (active < running && !waiting.length) {
      active++
      return longestMs
    }
    if (waiting.length >= capacity) return null
    const due = Date.now() + answerMs
    return new Promise((start) => waiting.push({ due, start }))
  }
  const release = () => {
    const next = waiting.shift()
    if (next) next.start(share(next.due))
    else active--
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
