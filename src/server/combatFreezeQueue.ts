/**
 * Runs `freeze` for one battle's fielded armies at a time, off the player's click (`freezeFieldedLater`): a request already
 * waiting is not queued twice, and a failed freeze is logged and leaves the queue running. A restart drops what waits,
 * which the hourly sweep of the `pending` freezes (`pendingCombatFreezes`) queues again.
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
