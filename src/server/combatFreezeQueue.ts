/**
 * A server told to stop finishes what waits, since the next one may serve another catalogue and could not freeze it;
 * what a crash or the deadline drops stays `pending` for the sweep (`sweepPendingFreezes`).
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
  /** Drops the rests between steps, and gives up after `timeoutMs`. */
  const shutdown = async (timeoutMs: number) => {
    stopping.abort()
    let deadline: NodeJS.Timeout | undefined
    await Promise.race([tail, new Promise<void>((resolve) => (deadline = setTimeout(resolve, timeoutMs)))])
    clearTimeout(deadline)
  }
  return Object.assign(queue, { shutdown })
}

export const SWEEP_PAGE = 200

/**
 * Each page starts after the last key of the one before, so a sweep reads every pending row once however many there
 * are.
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
