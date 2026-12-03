import { usePostHog } from '@posthog/react'
import { FoldVertical, UnfoldVertical } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { keepCompactLoadout } from './rosterArrangement'

/** Compact loadouts, beside the unit pane's other tools, where what it changes is in view. */
export function CompactLoadoutToggle({ compact, setCompact }: { compact: boolean; setCompact: (next: boolean) => void }) {
  const posthog = usePostHog()
  const label = compact ? 'Show full loadouts' : 'Compact loadouts'
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Button
            size="icon-sm"
            variant="ghost"
            aria-label="Compact loadouts"
            aria-pressed={compact}
            className={compact ? 'text-parchment' : undefined}
            onClick={() => {
              setCompact(!compact)
              keepCompactLoadout(!compact)
              posthog.capture('roster_loadout_compact_changed', { compact: !compact, from: 'loadout' })
            }}
          />
        }
      >
        {compact ? <UnfoldVertical aria-hidden /> : <FoldVertical aria-hidden />}
      </TooltipTrigger>
      <TooltipContent role="tooltip" side="bottom">
        {label}
      </TooltipContent>
    </Tooltip>
  )
}
