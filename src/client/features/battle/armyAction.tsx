import { ChevronRight, type LucideIcon } from 'lucide-react'
import type { ReactNode } from 'react'
import { buttonVariants } from '@/components/ui/button'

/** How a control that opens from an army looks: a chip under its name on the page, or a full row in its own dialog. */
export const armyAction = (rows: boolean) => ({
  className: rows
    ? 'flex min-h-14 w-full items-center gap-3 bleed-px-0 py-2 text-left hover:bg-raised'
    : buttonVariants({ variant: 'secondary', size: 'xs' }),
  face: (Icon: LucideIcon, name: string, detail?: ReactNode) =>
    rows ? (
      <>
        <Icon className="size-5 shrink-0 text-dim" aria-hidden />
        <span className="min-w-0 flex-1">
          <span className="block font-semibold text-bone">{name}</span>
          {detail ? <span className="block text-xs text-dim">{detail}</span> : null}
        </span>
        <ChevronRight className="size-4 shrink-0 text-parchment" aria-hidden />
      </>
    ) : (
      <>
        <Icon aria-hidden /> {name}
      </>
    ),
})
