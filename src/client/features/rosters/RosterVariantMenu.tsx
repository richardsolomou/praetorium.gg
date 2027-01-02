import { Link } from '@tanstack/react-router'
import { ArrowLeftRight, Check, GitBranchPlus, Layers, Unlink } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { cn } from '@/lib/utils'
import { type CompareStatus, compareFor as compareWith } from './useVariantCompare'
import { type Comparison, variantLabels } from './variantCompare'
import { Points, Summary } from './VariantsPanel'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '../../components/Menu'

export type RosterVariant = { id: string; name: string; automaticName?: boolean | null }

/** Always offered on the player's own list, so one without variants shows where to make the first. */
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
  onCreate,
  creating,
  onSplit,
  splitting,
}: {
  open: string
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
  onOpenOther: (id: string, against: string) => void
  onCreate: () => void
  creating: boolean
  /** Takes the open list out of the group. */
  onSplit: () => void
  splitting: boolean
}) {
  const grouped = variants.length > 1
  const labels = variantLabels(variants)
  const compareFor = (id: string) => compareWith(variants, against, id)
  return (
    <DropdownMenu live={grouped} onOpenChange={onOpenChange}>
      <DropdownMenuTrigger render={<Button variant={comparing ? 'secondary' : 'ghost'} size="xs" className="text-bone" />}>
        <Layers aria-hidden />
        <span>Variants</span>
        {grouped ? <span className="readout text-dim">({variants.length})</span> : null}
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-[min(20rem,calc(100vw-1rem))]">
        {grouped ? (
          <>
            {variants.map((variant, index) => {
              const member = comparison?.members.find((candidate) => candidate.id === variant.id)
              const current = variant.id === open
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
                  <Check aria-hidden className={cn('mt-0.5', current ? '' : 'invisible')} />
                  <span className="min-w-0 flex-1">
                    <span className="flex items-baseline gap-2">
                      <span className="min-w-0 flex-1 wrap-anywhere">{labels[index]}</span>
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
                </DropdownMenuItem>
              )
            })}
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={onToggle}>
              <ArrowLeftRight aria-hidden />
              {comparing ? 'Stop comparing' : 'Compare changes'}
            </DropdownMenuItem>
          </>
        ) : null}
        <DropdownMenuItem disabled={hold || creating} onClick={onCreate}>
          <GitBranchPlus aria-hidden /> Create variant
        </DropdownMenuItem>
        {grouped ? (
          <DropdownMenuItem disabled={splitting} onClick={onSplit}>
            <Unlink aria-hidden /> Make its own roster
          </DropdownMenuItem>
        ) : (
          <p className="px-2 pb-1.5 text-xs text-dim">A copy kept with this roster, to try changes and compare them.</p>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
