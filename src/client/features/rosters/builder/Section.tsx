import { type ComponentProps, type ReactNode, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { DisclosureChevron } from '../../../components/DisclosureChevron'

type Props = {
  title: string
  count: number
  children: ReactNode
  defaultOpen?: boolean
  /** Held by the caller, for a shelf that can empty and come back without forgetting whether it was open. */
  open?: boolean
  onOpenChange?: (open: boolean) => void
  /** What the shelf's units cost together, a figure at the right of its heading; a shelf priced this way counts units. */
  points?: number
  /** Ruled lines under a small heading, for a roster read as a list. */
  list?: boolean
  /**
   * On a phone the rules run to the edges of whatever names its padding as `--gutter`: a list's rows take
   * `--phone-bleed` into their padding to stay put, while a shelf of cards is left to its caller.
   */
  bleed?: boolean
  /** Leaves the panel unmeasured until the reader first toggles it, for a long list of shelves that start open. */
  measureOnToggle?: boolean
}

// Without its element, Base UI skips the style and size reads of an open panel as it mounts, which across a roster's
// shelves cost a phone tens of milliseconds; it reads them again on every toggle, so handing the element over with the
// first is enough.
const unmeasured = ({ ref: _ref, ...props }: ComponentProps<'div'>) => <div {...props} />

export function Section({
  title,
  count,
  children,
  defaultOpen = true,
  open,
  onOpenChange,
  points,
  list = false,
  bleed = true,
  measureOnToggle = false,
}: Props) {
  const [toggled, setToggled] = useState(false)
  return (
    <Collapsible
      render={<section />}
      defaultOpen={defaultOpen}
      open={open}
      onOpenChange={(next) => {
        setToggled(true)
        onOpenChange?.(next)
      }}
    >
      {/* Points come before the count in reading order and after it on screen, so the figure sits at the right edge. */}
      <div
        className={`relative flex w-full items-baseline gap-2 ${list ? 'py-0.5' : `border-b border-parchment/60 pt-3 pb-1.5 ${bleed ? 'phone-bleed bleed-px-0 max-sm:w-auto' : ''}`}`}
      >
        <h2 className={list ? 'eyebrow text-dim' : 'font-display text-xl leading-tight font-bold text-bone'}>{title}</h2>
        {points === undefined ? null : (
          <span className="figure readout order-2 ml-auto text-lg leading-none text-dim">
            {points}
            <span className="sr-only"> pts</span>
          </span>
        )}
        <span className="order-1 text-xs text-faint">
          <span className="readout">{count}</span>
          {points === undefined ? null : ` ${count === 1 ? 'unit' : 'units'}`}
        </span>
        <CollapsibleTrigger
          render={
            <Button
              variant="ghost"
              size="icon-xs"
              aria-label={`Toggle ${title}`}
              // The whole heading presses it. A button that moves under the press would take its stretched area with it.
              className="group -order-1 -ml-1.5 self-center bg-transparent hover:text-bone after:absolute after:inset-0 active:not-aria-[haspopup]:translate-none aria-expanded:bg-transparent"
            />
          }
        >
          <DisclosureChevron />
        </CollapsibleTrigger>
      </div>
      <CollapsibleContent render={measureOnToggle && !toggled ? unmeasured : undefined}>
        <div className={list ? `mb-3 divide-y divide-edge border-y border-edge ${bleed ? 'phone-bleed' : ''}` : 'pt-2 pb-1'}>
          {children}
        </div>
      </CollapsibleContent>
    </Collapsible>
  )
}
