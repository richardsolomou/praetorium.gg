import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'

/** The ruled table a printed datasheet lists its core abilities and army rules in, over the unit's own abilities. */
export function AbilityRows({ className, children }: { className?: string; children: ReactNode }) {
  return <div className={cn('phone-bleed divide-y divide-edge border-y border-edge', className)}>{children}</div>
}

/** A row of chips led by its label, in `AbilityRows`. */
export function ChipRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[6.25rem_minmax(0,1fr)] items-baseline gap-2 bleed-px-2 py-1.5">
      <h3 className="eyebrow">{label}</h3>
      <div className="flex flex-wrap items-center gap-1">{children}</div>
    </div>
  )
}
