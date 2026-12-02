import { Link } from '@tanstack/react-router'
import { type MouseEvent, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { cn } from '@/lib/utils'
import type { NamedRosterDifferences } from '../../../core/rosterDifferences'
import { variantName } from '../../../core/rosterVariants'
import { RosterDifferenceChips, type VariantSetup } from './RosterDifferences'
import type { RosterVariant } from './RosterVariantMenu'
import { type CompareStatus, defaultAgainst } from './useVariantCompare'
import { type Comparison, type Member, memberLabel, summaryOf } from './variantCompare'

const TONE = { added: 'text-achieved', removed: 'text-destructive', changed: 'text-info' }

/** Whether a variant's name is the player's own rather than the one it was made with; the base's name is the group's. */
const renamed = (variants: readonly RosterVariant[], index: number) =>
  index > 0 &&
  !variants[index]!.automaticName &&
  variants[index]!.name !==
    variantName(
      variants[0]!.name,
      variants.slice(0, index).map((variant) => variant.name),
    )

function Summary({ comparison, member }: { comparison: Comparison; member: Member }) {
  const base = comparison.members[0]!
  if (member === base) return <span className="text-faint">The list the others were made from</span>
  if (!member.units || !base.units) return <span className="text-faint">Can't be compared with the current army data</span>
  const parts = summaryOf(comparison, member, base)
  if (!parts.length) return <span className="text-faint">The same as the base</span>
  return (
    <>
      {parts.map((part, at) => (
        // oxlint-disable-next-line react/no-array-index-key -- Two squads changed alike read the same, and the parts never reorder.
        <span key={at}>
          {at ? <span className="text-faint"> · </span> : null}
          <span className={TONE[part.tone]}>{part.text}</span>
        </span>
      ))}
    </>
  )
}

function Points({ member }: { member: Member | undefined }) {
  if (!member) return null
  const over = member.points !== null && member.points > member.budget
  return (
    <span className="readout shrink-0 text-xs text-dim">
      <span className={cn('font-semibold', over ? 'text-destructive' : 'text-bone')}>{member.points ?? '—'}</span>/{member.budget}
    </span>
  )
}

// Only the left bar is coloured, so the panel's dividers between entries stay the same under the open one.
const ENTRY =
  'block w-full border-l-3 border-l-transparent px-3 py-2 text-left hover:bg-raised aria-[current=page]:border-l-parchment aria-[current=page]:bg-raised'

/**
 * Every list in the group with its points and what it changes from the base, the open one marked. Choosing another opens it
 * in the editor, still comparing; offline only the open list's changes from its base can be read, from what the device holds.
 */
export function VariantsPanel({
  open,
  variants,
  comparison,
  status,
  against,
  hold,
  differences,
  setup,
  onShowOpen,
  onOpenOther,
}: {
  open: string
  variants: readonly RosterVariant[]
  /** The group with the open list as the player is editing it; null when it cannot be read. */
  comparison: Comparison | null
  status: CompareStatus
  /** The list every other is compared with, carried to the list the player opens. */
  against: string
  hold: boolean
  differences: NamedRosterDifferences | null
  setup: VariantSetup
  /** Where the panel covers the roster, as on a phone, choosing the open list puts the panel away to show its roster. */
  onShowOpen?: () => void
  /** As another list opens, so the editor can carry what it keeps across and the list's comparison is on screen at once. */
  onOpenOther?: (id: string, against: string) => void
}) {
  const [notice, setNotice] = useState(false)
  const compareFor = (id: string) => (id === against ? defaultAgainst(variants, id) : against)
  const heading = (variant: RosterVariant, index: number) => (
    <>
      <span className="flex items-baseline justify-between gap-2">
        <span className="text-sm font-semibold text-bone">
          {memberLabel(index)}
          {variant.id === open ? <span className="font-normal text-faint"> · open</span> : null}
        </span>
        <Points member={comparison?.members.find((member) => member.id === variant.id)} />
      </span>
      {renamed(variants, index) ? <span className="block truncate text-xs text-dim">{variant.name || 'Unnamed roster'}</span> : null}
    </>
  )
  // A large group is compared across the lists the read chose; the rest stay reachable from the list compared with.
  const shown = comparison ? variants.filter((variant) => comparison.members.some((member) => member.id === variant.id)) : variants
  return (
    <nav aria-label="Variants" className="divide-y divide-edge overflow-y-auto">
      {comparison && comparison.total > comparison.members.length ? (
        <p className="px-3 py-2 text-xs text-dim">
          Showing {comparison.members.length} of {comparison.total} lists. Choose another in Showing changes from to compare with it.
        </p>
      ) : null}
      {shown.map((variant) => {
        const index = variants.indexOf(variant)
        const member = comparison?.members.find((candidate) => candidate.id === variant.id)
        // Offline before the group was read, only the open list's changes can be shown; online every list opens.
        return status !== 'offline' || variant.id === open ? (
          <Link
            key={variant.id}
            to="/rosters/$id"
            params={{ id: variant.id }}
            // The list opened keeps being compared with the same one, unless it is that one.
            search={{ compare: compareFor(variant.id) }}
            // Loaded as the pointer rests on it or it takes focus, so choosing it opens it at once.
            preload="intent"
            aria-current={variant.id === open ? 'page' : undefined}
            aria-disabled={hold || undefined}
            onClick={(event: MouseEvent) => {
              if (hold || variant.id === open) event.preventDefault()
              if (!hold && variant.id === open) onShowOpen?.()
              if (!hold && variant.id !== open) onOpenOther?.(variant.id, compareFor(variant.id))
            }}
            className={ENTRY}
          >
            {heading(variant, index)}
            {comparison && member ? (
              <span className="mt-1 line-clamp-2 block text-xs">
                <Summary comparison={comparison} member={member} />
              </span>
            ) : status === 'loading' ? (
              <Skeleton className="mt-1 h-4 w-3/4" />
            ) : differences && variant.id === open ? (
              // The device's own changes are the open list's, from its base, so no other list shows them.
              <span className="mt-1 block">
                <RosterDifferenceChips differences={differences} setup={setup} />
              </span>
            ) : null}
          </Link>
        ) : (
          <button key={variant.id} type="button" className={ENTRY} onClick={() => setNotice(true)}>
            {heading(variant, index)}
          </button>
        )
      })}
      {notice && status === 'offline' ? (
        <p className="px-3 py-2 text-xs text-dim">Comparing with another list needs a connection.</p>
      ) : null}
    </nav>
  )
}

/** What the strip says beside the list compared with while nothing can be marked against it yet, or at all. */
function StatusNote({ status, label, onRetry }: { status: CompareStatus; label: string; onRetry: () => void }) {
  if (status === 'loading') return <output className="animate-pulse text-faint">Comparing…</output>
  if (status === 'unbuildable') return <output>Can't compare with {label} with the current army data</output>
  if (status === 'unbuilt') return <output>Can't compare this list until its reset choices are fixed.</output>
  if (status === 'unpriced')
    return (
      <span className="flex items-center gap-2">
        <output>Couldn't price this list.</output>
        <Button variant="link" size="xs" className="h-auto p-0" onClick={onRetry}>
          Try again
        </Button>
      </span>
    )
  if (status === 'failed')
    return (
      <span className="flex items-center gap-2">
        <output>Couldn't read the other lists.</output>
        <Button variant="link" size="xs" className="h-auto p-0" onClick={onRetry}>
          Try again
        </Button>
      </span>
    )
  return null
}

/**
 * The strip under the header while comparing: which list the marks are against, and why nothing is marked while that list
 * is read or cannot be built, Show variants whenever the pane holds something else or is put away, and Done, which leaves
 * comparing.
 */
export function CompareStrip({
  open,
  variants,
  against,
  onAgainst,
  panelShown,
  onShowPanel,
  onDone,
  status,
  onRetry,
}: {
  open: string
  variants: readonly RosterVariant[]
  against: string
  onAgainst: (id: string) => void
  panelShown: boolean
  onShowPanel: () => void
  onDone: () => void
  status: CompareStatus
  onRetry: () => void
}) {
  // A list is not compared with itself, so the open one is not offered.
  const choices = variants.flatMap((variant, index) => (variant.id === open ? [] : [{ value: variant.id, label: memberLabel(index) }]))
  const label = choices.find((choice) => choice.value === against)?.label ?? ''
  return (
    // It sits above the roster's own scroll area, so it stays in view while the roster scrolls beneath it.
    <div
      data-compare-strip
      data-print-hide
      className="flex flex-wrap items-center gap-x-4 gap-y-1.5 border-b border-edge bg-info/10 px-3 py-1.5 text-xs text-dim"
    >
      {status === 'offline' ? (
        <span>Comparing with another list needs a connection.</span>
      ) : (
        <>
          <span className="flex items-center gap-2">
            Showing changes from
            <Select items={choices} value={against} onValueChange={(value) => value && onAgainst(value)}>
              <SelectTrigger size="sm" aria-label="Showing changes from">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {choices.map((choice) => (
                  <SelectItem key={choice.value} value={choice.value}>
                    {choice.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </span>
          <StatusNote status={status} label={label} onRetry={onRetry} />
        </>
      )}
      <span className="ml-auto flex items-center gap-1">
        {panelShown ? null : (
          <Button variant="ghost" size="sm" onClick={onShowPanel}>
            Show variants
          </Button>
        )}
        <Button variant="secondary" size="sm" onClick={onDone}>
          Done
        </Button>
      </span>
    </div>
  )
}
