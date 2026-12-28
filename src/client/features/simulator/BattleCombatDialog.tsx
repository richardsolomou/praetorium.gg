import { useCallback, useState } from 'react'
import type { BattleView } from '../../../core/battleView'
import { rosterSourceKey } from '../../../contracts/simulatorState'
import { SimulatorBody } from './CombatSimulator'
import { CombatDialog } from './RosterCombatDialog'
import { battleCombatRoster } from './battleCombatRoster'
import { useBattleUnitPicks } from './battlePicks'
import { localRosterKey, rosterUnitSide, type SessionState, type SimulatorContext } from './simulatorSession'
import { storedBattleToken } from '../../../contracts/battles'

export type KeptSimulation = { state: SessionState | null; comparing: boolean }
export type BattleCombatSelection = { playerId: string; unitKey?: string; kept?: KeptSimulation }

export function BattleCombatDialog({
  view,
  selection,
  onKeep,
  onClose,
}: {
  view: BattleView
  selection: BattleCombatSelection
  onKeep?: (change: Partial<KeptSimulation>) => void
  onClose: () => void
}) {
  const [comparing, setComparing] = useState(selection.kept?.comparing ?? false)
  const compare = (next: boolean) => {
    setComparing(next)
    onKeep?.({ comparing: next })
  }
  const keep = useCallback((state: SessionState | null) => onKeep?.({ state }), [onKeep])
  const stored = storedBattleToken(view.token)
  const recorded = useBattleUnitPicks(view)
  const fielded = view.players.map((player) => ({
    player,
    roster: battleCombatRoster(player, view.status === 'finished', stored, recorded[player.id]),
    // A battle stored nowhere, such as the sample, holds its armies only in this simulator, so a matchup
    // from it is never linked.
    key: stored ? rosterSourceKey({ battle: { token: view.token, playerId: player.id } }) : localRosterKey(`${view.token}:${player.id}`),
  }))
  const armies = fielded.flatMap(({ roster, ...army }) => (roster ? [{ ...army, roster }] : []))
  const context: SimulatorContext = {
    group: 'This battle',
    rosters: armies.map(({ player, roster, key }) => ({
      key,
      label: player.roster?.name ? `${player.roster.name} · ${player.name}` : player.name,
      catalogueId: roster.catalogueId,
      roster,
    })),
    // An army with no unit standing empties its side rather than reopening at full strength from its frozen list.
    gone: fielded.flatMap(({ roster, key }) => (roster ? [] : [key])),
  }
  const side = view.players.find((player) => player.id === selection.playerId)?.side
  const own = armies.filter(({ player }) => player.side === side)
  const others = armies.filter(({ player }) => player.side !== side)
  const [initial] = useState<SessionState>(() => {
    if (selection.kept?.state) return selection.kept.state
    const first = own.find(({ player }) => player.id === selection.playerId)
    const second = others[0]
    const selected = first?.roster.battle?.units.findIndex((unit) => unit.available && unit.key === selection.unitKey) ?? -1
    return {
      v: 1,
      sides: [
        first ? rosterUnitSide(first.roster, first.key, selected < 0 ? first.roster.pickIndex : selected) : null,
        second ? rosterUnitSide(second.roster, second.key, second.roster.pickIndex) : null,
      ],
      swapped: false,
    }
  })
  return (
    <CombatDialog battle wide={comparing} onClose={onClose}>
      <SimulatorBody
        entryPoint="battle"
        context={context}
        initial={initial}
        startWithRosters={comparing}
        onChange={keep}
        initialRosters={{ attacker: own.map(({ key }) => key), defender: others.map(({ key }) => key) }}
        sessionKey={`battle:${view.token}:${view.viewerId}:${selection.playerId}`}
        liveKey={JSON.stringify(armies.map(({ player, roster }) => [player.id, player.side, roster]))}
        onComparingChange={compare}
        ephemeral={!stored}
        inDialog
      />
    </CombatDialog>
  )
}
