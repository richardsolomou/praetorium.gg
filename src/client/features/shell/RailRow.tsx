import type { ReactElement, ReactNode } from 'react'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'

/**
 * The left inset puts the icon on the folded rail's centre line, open or folded, so folding hides the words and moves
 * no icon. The logo, search and section headings in `AppShell` hold their places the same way.
 */
export const RAIL_ROW_CLASS =
  'group flex h-8 items-center gap-3 rounded-md pr-3 pl-[calc(1.0625rem-0.5px)] text-sm font-medium text-dim transition-colors in-data-[rail=collapsed]:pr-0 hover:bg-raised/60 hover:text-bone aria-[current=page]:bg-raised aria-[current=page]:text-bone'

/** A row that is a button, lit while the menu or panel it opened is showing. */
export const RAIL_BUTTON_CLASS = `${RAIL_ROW_CLASS} w-full min-w-0 aria-expanded:bg-raised aria-expanded:text-bone`

/** The row's words, which a folded rail leaves to screen readers. */
export function RailLabel({ title, children }: { title?: string; children: ReactNode }) {
  return (
    <span title={title} className="truncate in-data-[rail=collapsed]:sr-only">
      {children}
    </span>
  )
}

/** Names a row on hover once the folded rail hides its words. */
export function RailTooltip({ label, collapsed, children }: { label: string; collapsed: boolean; children: ReactElement }) {
  return (
    <Tooltip disabled={!collapsed}>
      <TooltipTrigger delay={0} render={children} />
      <TooltipContent side="right" sideOffset={8}>
        {label}
      </TooltipContent>
    </Tooltip>
  )
}
