import { ArrowDownToLine, Clock, MapPin, Redo2 } from 'lucide-react'
import { FillBar } from '../../../components/FillBar'
import { SectionHeading } from '../../../components/SectionHeading'
import type { Load, StartGroup } from './startModel'

const ICONS: Record<StartGroup['formation'], typeof Clock> = {
  'deep-strike': ArrowDownToLine,
  'strategic-reserves': Clock,
  redeploy: Redo2,
  battlefield: MapPin,
}

export const START_HEADING = 'phone-bleed mb-0 gap-y-0 border-b border-parchment/60 bleed-px-0 pb-1 wrap-anywhere'

/** Heads the units that start in one place, with what those held back come to. */
export function StartHeading({ formation, label, points, count }: Pick<StartGroup, 'formation' | 'label' | 'points' | 'count'>) {
  const Icon = ICONS[formation]
  return (
    <SectionHeading
      icon={<Icon className="size-4 shrink-0 text-dim" aria-hidden />}
      title={label}
      count={count}
      className={START_HEADING}
      action={formation === 'battlefield' ? undefined : <span className="readout text-sm text-dim">{points} pts</span>}
    />
  )
}

/** How full a transport starts, under the units aboard it. */
export function LoadLine({ load }: { load: Load }) {
  return (
    <span className="readout flex items-center justify-end gap-2 pb-1 text-sm text-dim">
      {load.label}
      <FillBar value={load.used} of={load.capacity} className="h-1 w-16 shrink-0 rounded-full" />
    </span>
  )
}
