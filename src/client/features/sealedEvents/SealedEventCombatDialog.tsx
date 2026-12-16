import { useState } from 'react'
import { rosterSourceKey } from '../../../contracts/simulatorState'
import { SimulatorBody } from '../simulator/CombatSimulator'
import { CombatDialog } from '../simulator/RosterCombatDialog'
import type { RosterOwner } from '../simulator/rosterOwners'
import type { SimulatorContext } from '../simulator/simulatorSession'

/** Your pair's lists against your opponent's pair, or single lists when either player has no pair or the opponent is your teammate. */
export function sealedEventCombatPairing(teams: readonly (readonly string[])[], viewerId: string, opponentId: string) {
  const teamOf = (userId: string) => teams.find((team) => team.includes(userId))
  const own = teamOf(viewerId)
  const other = teamOf(opponentId)
  if (own && own === other) return { attacker: [viewerId], defender: [opponentId] }
  return { attacker: own ?? [viewerId], defender: other ?? [opponentId] }
}

export function SealedEventCombatDialog({
  token,
  eventToken,
  entries,
  teams,
  viewerId,
  opponentId,
  onClose,
}: {
  token: string
  eventToken: string
  entries: { userId: string; label: string; owner: RosterOwner }[]
  /** The players in each fixed pair, whose lists start out fighting together. */
  teams: string[][]
  viewerId: string
  opponentId: string
  onClose: () => void
}) {
  const [comparing, setComparing] = useState(true)
  const keyOf = (userId: string) => rosterSourceKey({ sealedEvent: { token, eventToken, userId } })
  const context: SimulatorContext = {
    group: 'Revealed rosters',
    rosters: entries.map((entry) => ({ key: keyOf(entry.userId), label: entry.label, owners: [entry.owner] })),
  }
  const pairing = sealedEventCombatPairing(teams, viewerId, opponentId)
  return (
    <CombatDialog onClose={onClose} wide={comparing}>
      <SimulatorBody
        entryPoint="roster"
        context={context}
        initialRosters={{ attacker: pairing.attacker.map(keyOf), defender: pairing.defender.map(keyOf) }}
        startWithRosters
        sessionKey={`sealed-event:${token}:${eventToken}:${viewerId}:${opponentId}`}
        eventPairing
        onComparingChange={setComparing}
        inDialog
      />
    </CombatDialog>
  )
}
