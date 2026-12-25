import { cn } from '@/lib/utils'
import type { BattleOutcome } from '../../../core/standings'
import type { Battle } from './battle'
import { BattleCard } from './BattleCard'

const LETTER: Record<BattleOutcome, string> = { won: 'W', lost: 'L', drawn: 'D' }

const LETTER_TINT: Record<BattleOutcome, string> = {
  won: 'bg-achieved text-void',
  lost: 'text-rust inset-ring-[1.5px] inset-ring-rust',
  drawn: 'text-dim inset-ring-[1.5px] inset-ring-runner-hi',
}

export function ResultLetter({ outcome }: { outcome: BattleOutcome }) {
  return (
    <span aria-hidden className={cn('grid h-6 w-5.5 shrink-0 place-items-center font-display text-sm font-bold', LETTER_TINT[outcome])}>
      {LETTER[outcome]}
    </span>
  )
}

/** With `viewerId`, a battle the reader sat in reads from their side. */
export function BattleLines({
  battles,
  label,
  viewerId,
  full = false,
}: {
  battles: readonly Battle[]
  label?: (battle: Battle) => string
  viewerId?: string
  full?: boolean
}) {
  return (
    <ul className="card-stack">
      {battles.map((battle) => (
        <li key={battle.token}>
          <BattleCard battle={battle} viewerId={viewerId} label={label?.(battle)} compact={!full} />
        </li>
      ))}
    </ul>
  )
}
