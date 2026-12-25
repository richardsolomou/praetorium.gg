import { ChevronRight } from 'lucide-react'
import { cn } from '@/lib/utils'

export function DisclosureChevron({
  open,
  className,
}: {
  /** For a toggle that holds its own state rather than a details or Collapsible. */ open?: boolean
  className?: string
}) {
  return (
    <ChevronRight
      aria-hidden
      className={cn(
        'size-4 shrink-0 text-dim transition-transform [[data-panel-open]_&]:rotate-90 [details[open]>summary_&]:rotate-90',
        open && 'rotate-90',
        className,
      )}
    />
  )
}
