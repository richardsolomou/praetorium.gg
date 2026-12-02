import { Link } from '@tanstack/react-router'
import { type MouseEvent, useId, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { Switch } from '@/components/ui/switch'
import { cn } from '@/lib/utils'
import type { NamedRosterDifferences } from '../../../core/rosterDifferences'
import { variantName } from '../../../core/rosterVariants'
import { RosterDifferenceChips, type VariantSetup } from './RosterDifferences'
import type { RosterVariant } from './RosterVariantMenu'
import { type Comparison, type Member, memberLabel, summaryOf } from './variantCompare'

const TONE = { added: 'text-achieved', removed: 'text-destructive', changed: 'text-info' }

/** Whether a variant's name is the player's own rather than the one it was made with; the base's name is the group's. */
const renamed = (variants: readonly RosterVariant[], index: number) =>
  index > 0 &&
  variants[index]!.name !==
    variantName(
      variants[0]!.name,
      variants.slice(0, index).map((variant) => variant.name),
    )

function Summary({ comparison, index }: { comparison: Comparison; index: number }) {
  if (!index) return <span className="text-faint">The list the others were made from</span>
  if (!comparison.members[index]!.compared || !comparison.members[0]!.compared)
    return <span className="text-faint">Can't be compared with the current army data</span>
  const parts = summaryOf(comparison, index)
  if (!parts.length) return <span className="text-faint">The same as the base</span>
  return (
    <>
      {parts.map((part, at) => (
        <span key={`${part.tone}:${part.text}`}>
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

const ENTRY =
  'block w-full border-l-3 border-transparent px-3 py-2 text-left hover:bg-raised aria-[current=page]:border-parchment aria-[current=page]:bg-raised'

/**
 * Every list in the group with its points and what it changes from the base, the open one marked. Choosing another opens it
 * in the editor, still comparing; offline only the open list's changes from its base can be read, from what the device holds.
 */
export function VariantsPanel({
  open,
  variants,
  comparison,
  pending,
  against,
  hold,
  differences,
  setup,
}: {
  open: string
  variants: readonly RosterVariant[]
  /** The group with the open list as the player is editing it; null when it cannot be read. */
  comparison: Comparison | null
  pending: boolean
  /** The list every other is compared with, carried to the list the player opens. */
  against: string
  hold: boolean
  differences: NamedRosterDifferences | null
  setup: VariantSetup
}) {
  const [notice, setNotice] = useState(false)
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
  return (
    <nav aria-label="Variants" className="divide-y divide-edge overflow-y-auto">
      {variants.map((variant, index) =>
        comparison || variant.id === open ? (
          <Link
            key={variant.id}
            to="/rosters/$id"
            params={{ id: variant.id }}
            search={{ compare: against }}
            aria-current={variant.id === open ? 'page' : undefined}
            aria-disabled={hold || undefined}
            onClick={(event: MouseEvent) => {
              if (hold || variant.id === open) event.preventDefault()
            }}
            className={ENTRY}
          >
            {heading(variant, index)}
            {comparison ? (
              <span className="mt-1 line-clamp-2 block text-xs">
                <Summary comparison={comparison} index={index} />
              </span>
            ) : pending ? (
              <Skeleton className="mt-1 h-4 w-3/4" />
            ) : differences ? (
              <span className="mt-1 block">
                <RosterDifferenceChips differences={differences} setup={setup} />
              </span>
            ) : null}
          </Link>
        ) : (
          <button key={variant.id} type="button" className={ENTRY} onClick={() => setNotice(true)}>
            {heading(variant, index)}
          </button>
        ),
      )}
      {notice && !comparison ? <p className="px-3 py-2 text-xs text-dim">Comparing with another list needs a connection.</p> : null}
    </nav>
  )
}

/**
 * The strip under the header while comparing: which list the marks are against, whether they show, a way back to the
 * Variants panel once it is put away, and Done, which leaves comparing.
 */
export function CompareStrip({
  variants,
  against,
  onAgainst,
  marks,
  onMarks,
  panelShown,
  onShowPanel,
  onDone,
  available,
}: {
  variants: readonly RosterVariant[]
  against: string
  onAgainst: (id: string) => void
  marks: boolean
  onMarks: (shown: boolean) => void
  panelShown: boolean
  onShowPanel: () => void
  onDone: () => void
  available: boolean
}) {
  const marksId = useId()
  return (
    // It sits above the roster's own scroll area, so it stays in view while the roster scrolls beneath it.
    <div
      data-compare-strip
      data-print-hide
      className="flex flex-wrap items-center gap-x-4 gap-y-1.5 border-b border-edge bg-info/10 px-3 py-1.5 text-xs text-dim"
    >
      {available ? (
        <>
          <span className="flex items-center gap-2">
            Showing changes from
            <Select
              items={variants.map((variant, index) => ({ value: variant.id, label: memberLabel(index) }))}
              value={against}
              onValueChange={(value) => value && onAgainst(value)}
            >
              <SelectTrigger size="sm" aria-label="Showing changes from">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {variants.map((variant, index) => (
                  <SelectItem key={variant.id} value={variant.id}>
                    {memberLabel(index)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </span>
          <span className="flex items-center gap-2">
            <Switch id={marksId} checked={marks} onCheckedChange={onMarks} />
            <label htmlFor={marksId}>Show changes</label>
          </span>
        </>
      ) : (
        <span>Comparing with another list needs a connection.</span>
      )}
      <span className="ml-auto flex items-center gap-1">
        {panelShown ? null : (
          <Button variant="ghost" size="sm" onClick={onShowPanel}>
            Variants
          </Button>
        )}
        <Button variant="secondary" size="sm" onClick={onDone}>
          Done
        </Button>
      </span>
    </div>
  )
}
