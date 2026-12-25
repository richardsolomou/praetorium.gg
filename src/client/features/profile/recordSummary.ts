import type { ServiceRecord } from '../../../core/serviceRecord'
import { countLabel, formatList } from '../../text'

/** In words, because `8–2–1` reads as a score to anybody who has not been told the order. */
export function recordSummary(record: Pick<ServiceRecord, 'battles' | 'won' | 'lost' | 'drawn'>) {
  if (!record.battles) return 'No finished battles to show.'
  const parts = [
    countLabel(record.won, 'win'),
    countLabel(record.lost, 'loss', 'losses'),
    ...(record.drawn ? [countLabel(record.drawn, 'draw')] : []),
  ]
  return `${formatList(parts)} from ${countLabel(record.battles, 'battle')}.`
}
