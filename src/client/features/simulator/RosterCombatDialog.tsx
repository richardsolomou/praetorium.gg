import { useQuery } from '@tanstack/react-query'
import { useState, type ReactNode } from 'react'
import { rosterSourceKey } from '../../../contracts/simulatorState'
import { Dialog, DialogBody, DialogContent, DialogHeader, DialogTitle } from '../../components/Dialog'
import { battleQuery } from '../../queries'
import { BattleDialogContent, BattlePromptDialog } from '../battle/BattlePromptDialog'
import { SimulatorBody } from './CombatSimulator'
import type { CombatRoster } from './useCombatant'
import {
  localRosterKey,
  rosterUnitSide,
  type SessionState,
  sessionSourceFromKey,
  sessionSourceKey,
  type SimulatorContext,
} from './simulatorSession'
import { useSimulatorDialogOpen } from './simulatorDialogOpen'

export function RosterCombatDialog({
  roster,
  onClose,
  startWithRosters = false,
}: {
  roster: CombatRoster
  onClose: () => void
  startWithRosters?: boolean
}) {
  const [comparing, setComparing] = useState(startWithRosters)
  // The draft is fielded as it stands, under its saved roster's key when it has one, so a link can still name it.
  const key = roster.saved ? sessionSourceKey(roster.saved.source) : localRosterKey('draft')
  const current = { ...roster, saved: { source: sessionSourceFromKey(key), name: 'Current roster' } }
  // A list fielded in a battle lists the battle's other armies beside it, as the battle froze them.
  const fieldedIn = roster.saved && 'battle' in roster.saved.source ? roster.saved.source.battle : null
  const battle = useQuery({ ...battleQuery(fieldedIn?.token ?? ''), enabled: Boolean(fieldedIn) })
  const view = battle.data && battle.data.kind !== 'unavailable' ? battle.data.view : undefined
  const armies = (view?.players ?? []).flatMap((player) =>
    !fieldedIn || player.id === fieldedIn.playerId || !player.roster?.built?.picks?.length
      ? []
      : [
          {
            key: rosterSourceKey({ battle: { token: fieldedIn.token, playerId: player.id } }),
            label: `${player.roster.name} · ${player.name}`,
            catalogueId: player.roster.built.catalogueId,
          },
        ],
  )
  const context: SimulatorContext = {
    group: fieldedIn ? 'This battle' : 'This roster',
    rosters: [{ key, label: 'Current roster', catalogueId: roster.catalogueId, roster: current }, ...armies],
  }
  const [initial] = useState<SessionState>(() => ({ v: 1, sides: [rosterUnitSide(roster, key, roster.pickIndex), null], swapped: false }))
  return (
    <CombatDialog onClose={onClose} title={startWithRosters ? 'Test targets' : 'Combat simulator'} wide={comparing}>
      <SimulatorBody
        entryPoint="roster"
        context={context}
        initial={initial}
        initialRosters={{ attacker: [key], defender: [] }}
        startWithRosters={startWithRosters}
        sessionKey={`draft:${key}`}
        onComparingChange={setComparing}
        inDialog
      />
    </CombatDialog>
  )
}

export function CombatDialog({
  children,
  onClose,
  battle = false,
  title = 'Combat simulator',
  wide = false,
}: {
  children: ReactNode
  onClose: () => void
  battle?: boolean
  title?: string
  wide?: boolean
}) {
  useSimulatorDialogOpen()
  const Root = battle ? BattlePromptDialog : Dialog
  const Content = battle ? BattleDialogContent : DialogContent
  return (
    <Root open onOpenChange={(open) => !open && onClose()} minimizedLabel="Combat simulator" resumeLabel="Return to simulator">
      {/* Focusing the first control would open its tooltip over the sides as the dialog appears. */}
      <Content size={wide ? 'lg' : 'md'} fill initialFocus={false}>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
        </DialogHeader>
        {/* The results are pinned over the foot from inside it, where a fade would take them too. */}
        <DialogBody fade="none" data-simulator-scroll className="block px-4 pt-4 pb-0">
          {children}
        </DialogBody>
      </Content>
    </Root>
  )
}
