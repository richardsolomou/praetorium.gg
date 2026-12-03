/**
 * What a combatant card says when its data is missing. The faction index and the unit's own reads fail apart; a
 * missing index already offers the one Retry, so the unit's notice waits for it. A unit read is final only for a
 * rules version proven gone (`frozenVersionGone`); any other failure may load later.
 */
export function combatantNotices({ indexMissing, unitFailed, gone }: { indexMissing: boolean; unitFailed: boolean; gone: boolean }) {
  return {
    index: indexMissing,
    unit: indexMissing || !unitFailed ? null : gone ? ('retired' as const) : ('retry' as const),
  }
}
