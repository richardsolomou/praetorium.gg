import { globalSingleton } from '../lib/globalSingleton'

/**
 * Runs `freeze` for one battle's fielded armies at a time, off the player's click (`freezeFieldedLater`): a request already
 * waiting is not queued twice, and a failed freeze is logged and leaves the queue running. A server told to stop finishes
 * what waits (`shutdown`), since the next one may serve another catalogue and could not freeze it. What a crash or the
 * deadline drops stays `pending`, and a sweep queues it again (`sweepPendingFreezes`).
 */
export function combatFreezeQueue(freeze: (battleId: string, rosterSeq: number | undefined, stopping: AbortSignal) => Promise<void>) {
  const stopping = new AbortController()
  const waiting = new Set<string>()
  let tail = Promise.resolve()
  const queue = (battleId: string, rosterSeq?: number) => {
    const key = JSON.stringify([battleId, rosterSeq ?? null])
    if (waiting.has(key)) return
    waiting.add(key)
    tail = tail
      .then(async () => {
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

/** This process's queue, a singleton of its own so that `shutdown.ts` finishes what waits before the server stops. */
export const serverFreezeQueue = (freeze: Parameters<typeof combatFreezeQueue>[0]) =>
  globalSingleton('praetorium.combat-freezes', () => combatFreezeQueue(freeze))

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
