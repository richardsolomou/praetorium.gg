import { useNavigate } from '@tanstack/react-router'
import { useCallback, useState } from 'react'
import { rosterMatchup, type SimulatorRosterSource } from '../../../contracts/simulatorState'
import { attachmentHost } from '../../../core/attachedUnits'
import type { RosterPick } from '../../../core/roster'
import { type CombatRoster, fieldedPicks } from '../simulator/useCombatant'
import { RosterSimulator, usePreloadedSimulator } from './RosterSimulator'
import type { RosterSetup } from './RosterSetupDialog'

/** Opens the combat simulator on one of the list's units, or `compare` for the whole list against targets. */
export function useRosterCombat({
  setup,
  name,
  positioned,
  annotated,
  savedId,
  simulatorSource,
}: {
  setup: Omit<RosterSetup, 'name'>
  name: string
  positioned: readonly RosterPick[]
  annotated: readonly RosterPick[]
  savedId: string
  /** Another player's list, which the standalone simulator can reopen, so Simulate defends with it there. */
  simulatorSource?: SimulatorRosterSource
}) {
  const navigate = useNavigate()
  usePreloadedSimulator()
  const [roster, setRoster] = useState<CombatRoster | null>(null)
  const [comparing, setComparing] = useState(false)
  const close = useCallback(() => setRoster(null), [])
  const openCombat = (pickIndex: number, compare: boolean) => {
    if (simulatorSource && !compare) {
      const host = attachmentHost(positioned, pickIndex)
      const { attachedTo: _attachedTo, note: _note, ...pick } = positioned[host]!
      void navigate({ to: '/simulator', search: { s: rosterMatchup(setup.catalogueId, pick, simulatorSource, host) } })
      return
    }
    setComparing(compare)
    setRoster({
      ...setup,
      // With a custom unit's abilities, which the simulator fields (`fieldedPicks`).
      picks: fieldedPicks(positioned, annotated),
      pickIndex,
      // A fielded list is simulated as its battle froze it, never through the saved roster, which may since have changed or gone private.
      ...(simulatorSource || savedId ? { saved: { source: simulatorSource ?? { id: savedId }, name: name || 'Roster' } } : {}),
    })
  }
  return { openCombat, simulator: roster ? <RosterSimulator roster={roster} startWithRosters={comparing} onClose={close} /> : null }
}
