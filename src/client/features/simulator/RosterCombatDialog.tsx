import { useState, type ReactNode } from 'react'
import { Dialog, DialogBody, DialogContent, DialogHeader, DialogTitle } from '../../components/Dialog'
import { BattleDialogContent, BattlePromptDialog } from '../battle/BattlePromptDialog'
import { CombatSimulatorMatchup } from './CombatSimulator'
import type { CombatRoster } from './useCombatant'
import { RosterCombatComparison } from './RosterCombatComparison'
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
  const [comparingRosters, setComparingRosters] = useState(startWithRosters)
  return (
    <CombatDialog onClose={onClose} title={startWithRosters ? 'Test targets' : 'Combat simulator'} wide={comparingRosters}>
      {startWithRosters ? (
        <RosterCombatComparison currentRoster={roster} />
      ) : (
        <RosterCombatComparison
          currentRoster={roster}
          units={{
            active: !comparingRosters,
            onActiveChange: (active) => setComparingRosters(!active),
            matchup: <CombatSimulatorMatchup source="roster" roster={roster} firstRosterId="current" inDialog />,
          }}
        />
      )}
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
        {/* The header's rule already sits above a unit matchup, so the matchup's own first rule is left off. */}
        <DialogBody data-simulator-scroll className="block px-4 pt-4 pb-0 [&>[aria-label='Combat_matchup']>:first-child]:border-t-0">
          {children}
        </DialogBody>
      </Content>
    </Root>
  )
}
