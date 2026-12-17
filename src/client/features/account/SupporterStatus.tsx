import type { ReactNode } from 'react'
import { Heart } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'

/** Public support shows the badge; private support counts but only the player sees it. */
export type SupportState = 'public' | 'private' | 'none'

const HEART_COLOUR: Record<SupportState, string> = {
  public: 'text-supporter',
  private: 'text-supporter/70',
  none: 'text-faint hover:text-bone',
}

/**
 * A heart beside a sign-in method's action that opens where the player's
 * support through it stands. Filled once the profile shows the Supporter badge.
 * A popover rather than a tooltip, so a tap on a phone opens it too.
 */
export function SupporterStatus({ label, state, children }: { label: string; state: SupportState; children: ReactNode }) {
  return (
    <Popover>
      <PopoverTrigger
        render={<Button variant="ghost" size="icon-sm" className={`${HEART_COLOUR[state]} pointer-coarse:size-11`} aria-label={label} />}
      >
        <Heart className={state === 'public' ? 'fill-current' : ''} aria-hidden />
      </PopoverTrigger>
      {/* The popover renders outside the account page, so it keeps a private sponsorship out of session replay itself. */}
      <PopoverContent align="end" side="bottom" className="ph-no-capture max-w-[calc(100vw-2rem)] space-y-2.5 p-3 text-xs text-dim">
        {children}
      </PopoverContent>
    </Popover>
  )
}
