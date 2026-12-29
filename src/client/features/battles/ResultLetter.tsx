import { cn } from '@/lib/utils'
import type { BattleOutcome } from '../../../core/standings'
import { battleOutcomeStage } from '../../battleStage'

const LETTER: Record<BattleOutcome, string> = { won: 'W', lost: 'L', drawn: 'D' }

const LETTER_TINT: Record<BattleOutcome, string> = {
  won: 'bg-achieved text-void',
  lost: 'text-rust inset-ring-[1.5px] inset-ring-rust',
  drawn: 'text-dim inset-ring-[1.5px] inset-ring-runner-hi',
}

export function ResultLetter({ outcome }: { outcome: BattleOutcome }) {
  return (
    <span className={cn('grid h-6 w-5.5 shrink-0 place-items-center font-display text-sm font-bold', LETTER_TINT[outcome])}>
      <span aria-hidden>{LETTER[outcome]}</span>
      <span className="sr-only">{battleOutcomeStage(outcome).name}</span>
    </span>
  )
}
