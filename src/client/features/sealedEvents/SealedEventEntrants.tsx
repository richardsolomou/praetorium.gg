import { Link } from '@tanstack/react-router'
import { Calculator, Eye, Lock } from 'lucide-react'
import type { ReactElement, ReactNode } from 'react'
import { buttonClass } from '../../components/buttonClass'
import { Button } from '@/components/ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import type { SealedEventEntryView } from '../../../core/sealedEvent'
import { formatList } from '../../text'
import { useDispositionNames } from '../battle/setup/chrome'
import { entrantGroups, type SealedEvent } from './sealedEvent'

export function SealedChip() {
  return (
    <span className="inline-flex shrink-0 items-center gap-1 rounded-md border border-parchment/60 px-1.5 py-px text-xs font-semibold text-parchment">
      <Lock className="size-3" aria-hidden /> Sealed
    </span>
  )
}

/** A pair is named with the card it sealed once the reader may see it: its own members before the reveal, everyone after. */
export function useEntrantGroups<T extends SealedEventEntryView>(
  sealedEvent: SealedEvent | undefined,
  accepted: readonly T[],
  label: (entry: SealedEventEntryView) => string,
) {
  const nameDisposition = useDispositionNames()
  if (!sealedEvent) return []
  return entrantGroups(sealedEvent, accepted, (members) => {
    const card = sealedEvent.entries.find((entry) => entry.userId === members[0]?.userId)?.team?.disposition
    const named = nameDisposition(card)?.name
    return [formatList(members.map(label)), named && `plays ${named}`].filter(Boolean).join(' · ')
  })
}

export function ViewRosterButton({
  token,
  eventToken,
  userId,
  label,
}: {
  token: string
  eventToken: string
  userId: string
  label: string
}) {
  return (
    <IconAction
      tooltip="View roster"
      trigger={
        <Link
          to="/rosters/$id"
          params={{ id: userId }}
          search={{ sealedEvent: token, event: eventToken }}
          aria-label={`View ${label}’s roster`}
          className={buttonClass({ variant: 'ghost', size: 'icon-sm', className: 'text-dim hover:text-info pointer-coarse:size-11' })}
        />
      }
    >
      <Eye aria-hidden />
    </IconAction>
  )
}

export function IconAction({ tooltip, trigger, children }: { tooltip: string; trigger: ReactElement; children: ReactNode }) {
  return (
    <Tooltip>
      <TooltipTrigger render={trigger}>{children}</TooltipTrigger>
      <TooltipContent role="tooltip" side="bottom">
        {tooltip}
      </TooltipContent>
    </Tooltip>
  )
}

export function SimulateButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <IconAction
      tooltip={`Simulate against ${label}`}
      trigger={
        <Button
          variant="ghost"
          size="icon-sm"
          className="text-dim hover:text-info pointer-coarse:size-11"
          aria-label={`Simulate against ${label}`}
          onClick={onClick}
        />
      }
    >
      <Calculator aria-hidden />
    </IconAction>
  )
}
