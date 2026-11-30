import { Copy, Eye } from 'lucide-react'
import type { RosterEngagement } from '../../../core/rosterTrending'
import { countLabel } from '../../text'

export function RosterActivityCounts({ engagement }: { engagement?: RosterEngagement }) {
  if (!engagement || (!engagement.keeps && !engagement.opens)) return null
  const reused = countLabel(engagement.keeps, 'copy', 'copies')
  const opened = countLabel(engagement.opens, 'open')
  return (
    <span className="inline-flex shrink-0 items-center gap-3 text-dim tabular-nums">
      <span className="inline-flex items-center gap-1.5" title={reused}>
        <Copy className="size-3.5" aria-hidden />
        <span aria-hidden>{engagement.keeps}</span>
        <span className="sr-only">{reused}</span>
      </span>
      <span className="inline-flex items-center gap-1.5" title={opened}>
        <Eye className="size-3.5" aria-hidden />
        <span aria-hidden>{engagement.opens}</span>
        <span className="sr-only">{opened}</span>
      </span>
    </span>
  )
}
