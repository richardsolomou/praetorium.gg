import { useCallback, useRef, useState } from 'react'
import type { BattleCombatSelection, KeptSimulation } from './BattleCombatDialog'

/** Closing the simulator keeps what was set up in it, so simulating the same army or unit again carries on from there. */
export function useCombatSelection() {
  const [combatSelection, setCombatSelection] = useState<BattleCombatSelection | null>(null)
  const last = useRef<BattleCombatSelection | null>(null)
  const simulate = useCallback((selection: BattleCombatSelection) => {
    const same =
      last.current?.playerId === selection.playerId &&
      (selection.unitKey === undefined || selection.unitKey === last.current.unitKey) &&
      last.current.kept?.state
    last.current = same ? last.current : selection
    setCombatSelection(last.current)
  }, [])
  const keepSimulation = useCallback((change: Partial<KeptSimulation>) => {
    if (last.current) last.current = { ...last.current, kept: { state: null, comparing: false, ...last.current.kept, ...change } }
  }, [])
  const closeSimulator = useCallback(() => setCombatSelection(null), [])
  return { combatSelection, simulate, keepSimulation, closeSimulator }
}
