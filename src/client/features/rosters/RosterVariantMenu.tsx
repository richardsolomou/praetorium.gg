import { Link } from '@tanstack/react-router'
import { ArrowLeftRight, Check, Layers } from 'lucide-react'
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { cn } from '@/lib/utils'
import { isOffline } from '../../offline/reads'
import { type CompareStatus, compareFor as compareWith } from './useVariantCompare'
import { type Comparison, variantLabels } from './variantCompare'
import { Points, Summary } from './VariantsPanel'

/** A list of the group, and whether its name is one the app gave it rather than the player's own. */
export type RosterVariant = { id: string; name: string; automaticName?: boolean | null }

/**
 * An owned list's variant group, as one labelled menu beside the header's actions: every list of the group with its points
 * and what it changes from the base, to open it, then a way to start or stop comparing the open list with the others.
 */
export function RosterVariantMenu({
  open,
  variants,
  comparison,
  status,
  comparing,
  against,
  hold,
  onOpenChange,
  onToggle,
  onOpenOther,
}: {
  open: string
  /** The group, base first; a list with no variants has only itself. */
  variants: readonly RosterVariant[]
  /** The group with the open list as the player is editing it; null until it is read, or when it cannot be. */
  comparison: Comparison | null
  status: CompareStatus
  comparing: boolean
  /** The list the open one is compared with, carried to the list the player opens while comparing. */
  against: string
  /** Held while an edit saves, so leaving cannot drop it. */
  hold: boolean
  /** The group is read while the menu is open, for each list's points and changes. */
  onOpenChange: (open: boolean) => void
  onToggle: () => void
  /** As another list opens while comparing, so the editor can carry its comparison across. */
  onOpenOther: (id: string, against: string) => void
}) {
  const [notice, setNotice] = useState(false)
  if (variants.length < 2) return null
  // Offline only the open list stays in reach, as in the Variants panel, so a tap never leaves it for a list that can't load.
  const offline = isOffline()
  const labels = variantLabels(variants)
  const compareFor = (id: string) => compareWith(variants, against, id)
  return (
    <DropdownMenu
      onOpenChange={(next) => {
        if (!next) setNotice(false)
        onOpenChange(next)
      }}
    >
      <DropdownMenuTrigger render={<Button variant={comparing ? 'secondary' : 'ghost'} size="sm" />}>
        <Layers aria-hidden />
        <span className="hidden sm:inline">Variants</span>
        <span className="readout text-dim">
          <span className="sr-only sm:hidden">Variants </span>({variants.length})
        </span>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-[min(20rem,calc(100vw-1rem))]">
        {variants.map((variant, index) => {
          const member = comparison?.members.find((candidate) => candidate.id === variant.id)
          const current = variant.id === open
          const heading = (
            <>
              <Check aria-hidden className={cn('mt-0.5', current ? '' : 'invisible')} />
              <span className="min-w-0 flex-1">
                <span className="flex items-baseline gap-2">
                  <span className="min-w-0 flex-1 truncate">{labels[index]}</span>
                  <Points member={member} />
                </span>
                {/* Every row keeps one line's room whatever the read does, so no row moves under a tap while the menu is open. */}
                <span className="mt-0.5 block min-h-5 text-xs">
                  {comparison && member ? (
                    <Summary comparison={comparison} member={member} />
                  ) : !comparison && status === 'loading' ? (
                    <Skeleton className="mt-0.5 h-4 w-3/4" />
                  ) : null}
                </span>
              </span>
            </>
          )
          if (offline && !current)
            return (
              <DropdownMenuItem key={variant.id} closeOnClick={false} onClick={() => setNotice(true)} className="items-start">
                {heading}
              </DropdownMenuItem>
            )
          return (
            <DropdownMenuItem
              key={variant.id}
              // Opening another list keeps comparing, with the same list unless it is the one opened.
              render={
                <Link
                  to="/rosters/$id"
                  params={{ id: variant.id }}
                  search={comparing ? { compare: compareFor(variant.id) } : {}}
                  aria-current={current ? 'page' : undefined}
                />
              }
              disabled={hold && !current}
              onClick={(event) => {
                if (current) event.preventDefault()
                else if (comparing) onOpenOther(variant.id, compareFor(variant.id))
              }}
              className={cn('items-start', current && 'text-bone')}
            >
              {heading}
            </DropdownMenuItem>
          )
        })}
        {notice && offline ? <p className="px-1.5 py-1 text-xs text-dim">Opening another list needs a connection.</p> : null}
        <DropdownMenuSeparator />
        <DropdownMenuItem onClick={onToggle}>
          <ArrowLeftRight aria-hidden />
          {comparing ? 'Stop comparing' : 'Compare changes'}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
