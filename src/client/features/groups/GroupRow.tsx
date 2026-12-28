import { ChevronRight, type LucideIcon } from 'lucide-react'
import { cn } from '@/lib/utils'

/** A line for something the group plays besides single battles, which opens it over the page. */
export function GroupRow({
  icon: Icon,
  title,
  detail,
  className,
  onOpen,
  ...data
}: {
  icon: LucideIcon
  title: string
  detail?: string
  className?: string
  onOpen: () => void
  'data-running'?: string
}) {
  return (
    <button
      type="button"
      {...data}
      className={cn('flex min-h-12 w-full items-center gap-2 bleed-px-2 py-2.5 text-left transition-colors hover:bg-raised', className)}
      onClick={onOpen}
    >
      <span className="grid size-6 shrink-0 place-items-center">
        <Icon className="size-4 text-dim" aria-hidden />
      </span>
      <span className="min-w-0 flex-1 text-sm font-semibold">{title}</span>
      {detail ? <span className="min-w-0 truncate text-right text-xs text-dim">{detail}</span> : null}
      <ChevronRight className="size-4 shrink-0 text-faint" aria-hidden />
    </button>
  )
}
