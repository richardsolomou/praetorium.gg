import { Info } from 'lucide-react'
import type { ReactElement, ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { DialogBody, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from '../../components/Dialog'
import { BattleDialogContent, BattlePromptDialog } from './BattlePromptDialog'
import { CARD_NAME, CARD_NAME_LINK } from './battleTints'
import { RuleSummaryText } from '../../components/RuleSummaryText'
import type { RuleSummary } from '../../../contracts/rules'
import type { MissionTwist } from '../../../contracts/missions'
import { useMissionSummary } from '../../ruleSummaries'

export type Twist = MissionTwist

/**
 * The pack may not type the twist's replacement, or the battle was set up before Praetorium applied it
 * (`twistPrimaries`), so the table scores it by its summary.
 */
export const primaryUnapplied = (twist: Twist, twistPrimaries: boolean) =>
  twist.changesPrimary === true && !(twist.replacesPrimary && twistPrimaries)

function TwistDialog({
  twist,
  summary,
  trigger,
  children,
}: {
  twist: Twist
  summary: RuleSummary
  trigger: ReactElement
  children: ReactNode
}) {
  return (
    <BattlePromptDialog minimizedLabel={twist.name} resumeLabel="Return to twist">
      <DialogTrigger render={trigger}>{children}</DialogTrigger>
      <BattleDialogContent size="md">
        <DialogHeader>
          <DialogTitle>{twist.name}</DialogTitle>
          <DialogDescription>What this twist changes for the whole battle.</DialogDescription>
        </DialogHeader>
        <DialogBody>
          <RuleSummaryText summary={summary} />
        </DialogBody>
      </BattleDialogContent>
    </BattlePromptDialog>
  )
}

export function TwistName({ twist }: { twist: Twist }) {
  const { summary } = useMissionSummary('mission-twist', twist.id)
  if (!summary) return <span className={CARD_NAME}>{twist.name}</span>
  return (
    <TwistDialog
      twist={twist}
      summary={summary}
      trigger={<button type="button" aria-label={`Read ${twist.name}`} className={cn(CARD_NAME, CARD_NAME_LINK, 'text-left')} />}
    >
      {twist.name}
    </TwistDialog>
  )
}

export function PrimaryTwistNote({ twist, className }: { twist: Twist; className?: string }) {
  const { summary } = useMissionSummary('mission-twist', twist.id)
  return (
    <div className={cn('border-l-2 border-discarded/60 pl-3 text-xs text-discarded', className)}>
      {summary ? (
        <RuleSummaryText summary={summary} className="mt-0 text-xs text-discarded" />
      ) : (
        <p>{twist.name} replaces the Primary Mission cards.</p>
      )}
      <p className="mt-1.5">
        Praetorium doesn’t apply this yet: it keeps naming and scoring the primary this matchup gave each side. Both players score the
        primary {twist.name} gives them instead.
      </p>
    </div>
  )
}

/**
 * Its own control, and on every twist rather than only the chosen one: reading a twist and picking it are
 * different intentions, and one press should never do the other.
 */
export function TwistInfo({ twist }: { twist: Twist }) {
  const { summary } = useMissionSummary('mission-twist', twist.id)
  if (!summary) return null
  return (
    <TwistDialog
      twist={twist}
      summary={summary}
      trigger={
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={`Read ${twist.name}`}
          title={`What ${twist.name} changes`}
          className="absolute top-1 right-1 text-dim hover:text-bone"
        />
      }
    >
      <Info />
    </TwistDialog>
  )
}
