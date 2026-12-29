import { cn } from '@/lib/utils'
import type { SummarySide } from '../../battleSummary'
import { FactionMark } from '../../components/FactionMark'
import { nameColour } from '../../playerName'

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
