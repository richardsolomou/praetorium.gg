import type { CombatResult } from '../../../core/combat'
import type { CombatMetric } from '../../../core/rosterCombatTable'
import { cn } from '@/lib/utils'

export const UNCAPPED_DAMAGE_EXPLANATION =
  'Damage dealt on average, without stopping at the target’s total wounds, so attackers that all usually destroy it can still be compared. Damage past a model’s last wound is lost, because it doesn’t carry over to the next model.'

export const UNCAPPED_KILLS_EXPLANATION =
  'Models destroyed on average if the target had enough models to take every attack. Compares attackers that all usually destroy a small unit.'

export const DAMAGE_PER_POINTS_EXPLANATION =
  'Wounds the target loses on average, shooting and melee together, for every 100 points attacking, attached units included. Stops at the target’s total wounds, so attackers that usually destroy it look worse than they would against a bigger unit.'

export const POINTS_REMOVED_EXPLANATION =
  'The points of the models destroyed on average. A unit’s points, enhancements included, are shared equally between its models at the size it was fielded. A wounded model still standing removes nothing.'

/** A chance as a percentage, with two decimals below one percent so rare outcomes don't read as zero. */
export const chanceLabel = (value: number) => {
  const chance = value * 100
  if (chance > 0 && chance < 0.01) return '<0.01%'
  return `${chance.toFixed(chance > 0 && chance < 1 ? 2 : 1)}%`
}

export function formatCombatValue(result: Pick<CombatResult, CombatMetric> | undefined, metric: CombatMetric) {
  if (!result) return '—'
  return metric === 'wipe' ? chanceLabel(result.wipe) : (result[metric]?.toFixed(2) ?? '—')
}

export function CombatValue({
  result,
  metric,
  className = '',
}: {
  result?: Pick<CombatResult, CombatMetric>
  metric: CombatMetric
  className?: string
}) {
  return (
    <span data-combat-wipe={metric === 'wipe' ? '' : undefined} className={cn('readout', className)}>
      {formatCombatValue(result, metric)}
    </span>
  )
}
