import { usePostHog } from '@posthog/react'
import { FoldVertical, UnfoldVertical } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { keepCompactLoadout } from './rosterArrangement'

export const COMPACT_LOADOUTS_LABEL = 'Compact loadouts'

/** Turns compact loadouts on or off, from the unit pane's icon or its folded menu alike. */
export function useCompactLoadoutChange() {
  const posthog = usePostHog()
  return (compact: boolean) => {
    keepCompactLoadout(compact)
    posthog.capture('roster_loadout_compact_changed', { compact, from: 'loadout' })
  }
}

/** Compact loadouts, beside the unit pane's other tools, where what it changes is in view. */
export function CompactLoadoutToggle({ compact }: { compact: boolean }) {
  const change = useCompactLoadoutChange()
  const label = compact ? 'Show full loadouts' : COMPACT_LOADOUTS_LABEL
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Button
            size="icon-sm"
            variant="ghost"
            aria-label={COMPACT_LOADOUTS_LABEL}
            aria-pressed={compact}
            className={compact ? 'text-parchment' : undefined}
            onClick={() => change(!compact)}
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
