import { ChevronRight } from 'lucide-react'
import { cn } from '@/lib/utils'
import type { SummarySide } from '../../battleSummary'
import { FactionMark } from '../../components/FactionMark'
import { nameColour } from '../../playerName'

export const HOME_LIST = 'phone-bleed divide-y divide-edge border-y border-edge'
export const HOME_ROW = 'group flex min-h-13 items-center gap-3 bleed-px-2 py-2.5 transition-colors hover:bg-raised'

export const RowChevron = () => <ChevronRight className="size-4 shrink-0 text-dim group-hover:text-parchment" aria-hidden />

/** A side's players on one line, or one under the other when `stacked`. */
export function SideNames({ side, stacked = false, className }: { side?: SummarySide; stacked?: boolean; className?: string }) {
  if (!side?.seats.length) return <span className={cn('block truncate font-semibold text-faint', className)}>Open seat</span>
  return (
    <span className={cn('block truncate font-semibold', className)}>
      {side.seats.map(({ player }, index) => (
        <span key={player.id || player.name} className={stacked ? 'block truncate' : undefined}>
          {index && !stacked ? <span className="text-faint"> & </span> : null}
          <span style={player.id ? nameColour(player) : undefined}>{player.name}</span>
        </span>
      ))}
    </span>
  )
}

export function SideMark({ side, className }: { side?: SummarySide; className: string }) {
  const faction = side?.seats.find((seat) => seat.faction)?.faction
  return faction ? <FactionMark faction={faction} className={cn('shrink-0', className)} /> : null
}
