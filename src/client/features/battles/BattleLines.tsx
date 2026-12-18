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

/** One result as a letter tile, the way a form guide prints it; the caller names it for assistive technology. */
export function ResultLetter({ outcome }: { outcome: BattleOutcome }) {
  return (
    <span aria-hidden className={cn('grid h-6 w-5.5 shrink-0 place-items-center font-display text-sm font-bold', LETTER_TINT[outcome])}>
      {LETTER[outcome]}
    </span>
  )
}

/**
 * Battles as a short list of cards (`BattleCard`) with no heading or menus of their own, for a section that frames them.
 * They are compact unless `full`: who played whom with what, the score, and when, with the footer a link away.
 *
 * With `viewerId`, a battle the reader sat in reads from their side, and a finished one leads with how it went for them.
 */
export function BattleLines({
  battles,
  label,
  viewerId,
  full = false,
}: {
  battles: readonly Battle[]
  /** What the battle was played for, leading when it was played. */
  label?: (battle: Battle) => string
  viewerId?: string
  /** Full cards with their footers, for a page with the room to show each battle in full. */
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
