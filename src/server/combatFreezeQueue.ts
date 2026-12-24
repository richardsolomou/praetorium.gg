/**
 * How long a freeze waits from when it is queued, as its army is appended. Freezing takes several times the thread that
 * answering the player who chose the army does, so begun at once it runs into that answer. The wait is a fixed one, so an
 * answer slower than it still shares the thread.
 */
export const ANSWER_FIRST_MS = 250

/**
 * Runs `freeze` for one battle's fielded armies at a time, off the player's click (`freezeFieldedLater`) and after a wait
 * that lets their answer go first (`ANSWER_FIRST_MS`): a request already waiting is not queued twice, and a failed freeze
 * is logged and leaves the queue running. A server told to stop finishes what waits (`shutdown`), since the next one may
 * serve another catalogue and could not freeze it. What a crash or the deadline drops stays `pending`, and a sweep queues
 * it again (`sweepPendingFreezes`).
 */
export function combatFreezeQueue(freeze: (battleId: string, rosterSeq: number | undefined, stopping: AbortSignal) => Promise<void>) {
  const stopping = new AbortController()
  const waiting = new Set<string>()
  let tail = Promise.resolve()
  const queue = (battleId: string, rosterSeq?: number) => {
    const key = JSON.stringify([battleId, rosterSeq ?? null])
    if (waiting.has(key)) return
    waiting.add(key)
    const startAt = Date.now() + ANSWER_FIRST_MS
    tail = tail
      .then(async () => {
        await rest(startAt - Date.now(), stopping.signal)
        waiting.delete(key)
        await freeze(battleId, rosterSeq, stopping.signal)
      })
      .catch((error: unknown) => console.error({ event: 'combat_freeze_failed', when: 'background', error }))
  }
  /** Settles once everything queued has frozen, without rests between their steps, or after `timeoutMs`. */
  const shutdown = async (timeoutMs: number) => {
    stopping.abort()
    let deadline: NodeJS.Timeout | undefined
    await Promise.race([tail, new Promise<void>((resolve) => (deadline = setTimeout(resolve, timeoutMs)))])
    clearTimeout(deadline)
  }
  return Object.assign(queue, { shutdown })
}

/** Settles after `ms`, or as soon as the server is told to stop. */
const rest = (ms: number, stopping: AbortSignal) =>
  new Promise<void>((resolve) => {
    if (ms <= 0 || stopping.aborted) return resolve()
    const done = () => {
      clearTimeout(timer)
      stopping.removeEventListener('abort', done)
      resolve()
    }
    const timer = setTimeout(done, ms)
    stopping.addEventListener('abort', done)
  })

/** How many `pending` freezes the sweep reads at a time. */
export const SWEEP_PAGE = 200

/**
 * Queues every army still marked `pending` by its own key, a page at a time in key order, each page after the last key of
 * the one before, so a sweep reads every pending row once however many there are.
 */
export async function sweepPendingFreezes(
  repository: {
    pendingCombatFreezes: (page: { after: string; limit: number }) => Promise<{ key: string; battleId: string; rosterSeq: number }[]>
  },
  freezeLater: (battleId: string, rosterSeq: number) => void,
) {
  for (let after = ''; ;) {
    const page = await repository.pendingCombatFreezes({ after, limit: SWEEP_PAGE })
    for (const { battleId, rosterSeq } of page) freezeLater(battleId, rosterSeq)
    if (page.length < SWEEP_PAGE) return
    after = page.at(-1)!.key
  }
}
