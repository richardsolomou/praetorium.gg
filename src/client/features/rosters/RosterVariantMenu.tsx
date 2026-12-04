import { useQueryClient } from '@tanstack/react-query'
import { Link, useNavigate, useRouter } from '@tanstack/react-router'
import { ArrowLeftRight, Check, Layers } from 'lucide-react'
import { useEffect, useRef } from 'react'
import { toast } from 'sonner'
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
import { localDocument } from '../../offline/localRuntime'
import { rosterBootstrapKey } from '../../queries/queryKeys'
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
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const router = useRouter()
  // Only the latest tap may open a list or speak, so an earlier offline read that lands late never overrides it. Any
  // navigation since, or leaving the editor, counts as a later choice, even one that comes back to the same address.
  const latestTap = useRef(0)
  useEffect(() => {
    const taps = latestTap
    const stop = router.subscribe('onBeforeNavigate', () => {
      taps.current++
    })
    return () => {
      stop()
      taps.current++
    }
  }, [router])
  if (variants.length < 2) return null
  const labels = variantLabels(variants)
  const compareFor = (id: string) => compareWith(variants, against, id)
  return (
    <DropdownMenu onOpenChange={onOpenChange}>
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
                const tap = ++latestTap.current
                if (current) return event.preventDefault()
                const compare = comparing ? compareFor(variant.id) : undefined
                if (compare) onOpenOther(variant.id, compare)
                // A modified click opens the link as the browser does, wherever it lands.
                if (!isOffline() || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
                // Offline a list opens only from a copy this device keeps, so one it never saved stays put and says why.
                event.preventDefault()
                const stillLatest = () => latestTap.current === tap
                const openList = () => void navigate({ to: '/rosters/$id', params: { id: variant.id }, search: compare ? { compare } : {} })
                // The route opens a list it read before from that read, as well as from the device's own copy.
                if (queryClient.getQueryData(rosterBootstrapKey(variant.id))) return openList()
                void localDocument(`roster:${variant.id}`).then(
                  (saved) => {
                    // A read that lands after the player chose again, moved on, or stopped comparing leaves them where they are.
                    if (!stillLatest()) return
                    if (saved) openList()
                    else toast.error('Opening this list needs a connection.')
                  },
                  () => stillLatest() && toast.error("Couldn't open this list. Try again."),
                )
              }}
              className={cn('items-start', current && 'text-bone')}
            >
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
            </DropdownMenuItem>
          )
        })}
        <DropdownMenuSeparator />
        <DropdownMenuItem onClick={onToggle}>
          <ArrowLeftRight aria-hidden />
          {comparing ? 'Stop comparing' : 'Compare changes'}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
