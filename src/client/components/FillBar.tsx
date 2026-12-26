import { cn } from '@/lib/utils'

/** How much of a limit is used, drawn beside the figures that say it. */
export function FillBar({ value, of, tone = 'bg-parchment', className }: { value: number; of: number; tone?: string; className?: string }) {
  return (
    <span className={cn('block overflow-hidden bg-edge', className)} aria-hidden>
      <span className={cn('block h-full transition-[width]', tone)} style={{ width: `${of > 0 ? Math.min(value / of, 1) * 100 : 0}%` }} />
    </span>
  )
}
