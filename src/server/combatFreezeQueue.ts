/**
 * Runs `freeze` for one battle's fielded armies at a time, off the player's click (`freezeFieldedLater`): a request already
 * waiting is not queued twice, and a failed freeze is logged and leaves the queue running. A restart drops what waits,
 * which the hourly sweep of the `pending` freezes (`sweepPendingFreezes`) queues again.
 */
export function combatFreezeQueue(freeze: (battleId: string, rosterSeq?: number) => Promise<void>) {
  const waiting = new Set<string>()
  let tail = Promise.resolve()
  return (battleId: string, rosterSeq?: number) => {
    const key = JSON.stringify([battleId, rosterSeq ?? null])
    if (waiting.has(key)) return
    waiting.add(key)
    tail = tail
      .then(async () => {
        waiting.delete(key)
        await freeze(battleId, rosterSeq)
      })
      .catch((error: unknown) => console.error({ event: 'combat_freeze_failed', when: 'background', error }))
  }
}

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
