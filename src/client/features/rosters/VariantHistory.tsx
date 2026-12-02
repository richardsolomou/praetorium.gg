import { useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { type MouseEvent, useId, useState } from 'react'
import { buttonVariants } from '@/components/ui/button'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { Switch } from '@/components/ui/switch'
import { cn } from '@/lib/utils'
import type { NamedRosterDifferences } from '../../../core/rosterDifferences'
import type { UnitGroup } from '../../../core/unitGroups'
import { variantName } from '../../../core/rosterVariants'
import { type ComparedUnit, type LoadoutChange, compareCell } from '../../../core/variantComparison'
import { OUTLINE_TAG } from '../../components/rosterSetup'
import { DialogBody, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '../../components/Dialog'
import type { rosterVariantComparison } from '../../functions'
import { isOffline } from '../../offline/reads'
import { rosterVariantComparisonQuery } from '../../queries/rosters'
import { countLabel } from '../../text'
import { RosterDifferenceChips, RosterDifferenceList, type VariantSetup } from './RosterDifferences'
import type { RosterVariant } from './RosterVariantMenu'
import { rosterShelves, type ShelfArrangement } from './builder/shelves'

type Comparison = NonNullable<Awaited<ReturnType<typeof rosterVariantComparison>>>
type Member = Comparison['members'][number]

/** What a list is called in the group: the base, or a variant by its place. */
const memberLabel = (index: number) => (index ? `Variant ${index + 1}` : 'Base')

const wargearText = ({ name, count }: { name: string; count: number }) => (count > 1 ? `${count}x ${name}` : name)

/** A unit's loadout in one line, as the editor's roster reads it. */
function unitLine(unit: ComparedUnit) {
  return [
    unit.models > 1 ? countLabel(unit.models, 'model') : null,
    unit.warlord ? 'Warlord' : null,
    unit.enhancement,
    ...unit.upgrades,
    ...unit.wargear.map(wargearText),
    unit.rides ? `Starts in ${unit.rides}` : null,
  ]
    .filter((part) => part !== null)
    .join(' · ')
}

/** Each part of a changed loadout as it was and as it is now; an empty side reads as "none". */
function changedParts(from: ComparedUnit, to: ComparedUnit, change: LoadoutChange) {
  const count = (unit: ComparedUnit, name: string) => unit.wargear.find((piece) => piece.name === name)?.count ?? 0
  const piece = (unit: ComparedUnit, name: string) => (count(unit, name) ? wargearText({ name, count: count(unit, name) }) : '')
  const leads = (name: string | null) => (name ? `Leads ${name}` : '')
  const rides = (name: string | null) => (name ? `Starts in ${name}` : '')
  return [
    change.models ? { was: countLabel(change.models.from, 'model'), now: countLabel(change.models.to, 'model') } : null,
    ...[...new Set([...change.lost, ...change.gained].map((gear) => gear.name))].map((name) => ({
      was: piece(from, name),
      now: piece(to, name),
    })),
    change.warlord ? { was: change.warlord.from ? 'Warlord' : '', now: change.warlord.to ? 'Warlord' : '' } : null,
    change.enhancement ? { was: change.enhancement.from ?? '', now: change.enhancement.to ?? '' } : null,
    ...change.upgrades.lost.map((name) => ({ was: name, now: '' })),
    ...change.upgrades.gained.map((name) => ({ was: '', now: name })),
    change.joins ? { was: leads(change.joins.from), now: leads(change.joins.to) } : null,
    change.rides ? { was: rides(change.rides.from), now: rides(change.rides.to) } : null,
  ].filter((part) => part !== null)
}

/** The setup a list differs from the base in, by the ids behind it. */
function setupChanges(member: Member, base: Member) {
  return [
    member.detachmentIds.join() !== base.detachmentIds.join() ? `Detachment: ${member.detachments.join(' + ') || 'none'}` : null,
    member.disposition !== base.disposition ? 'Disposition changed' : null,
    member.budget !== base.budget ? `${member.budget} points` : null,
    member.rules.join() !== base.rules.join() ? 'Format rules changed' : null,
  ].filter((part) => part !== null)
}

type SummaryPart = { tone: 'added' | 'removed' | 'changed'; text: string }

/** A list's changes from the base in a few words each, in the order its roster reads. */
function summaryOf(comparison: Comparison, index: number): SummaryPart[] {
  const parts: SummaryPart[] = setupChanges(comparison.members[index]!, comparison.members[0]!).map((text) => ({ tone: 'changed', text }))
  for (const row of comparison.rows) {
    const { units, removed } = compareCell(row.cells[index]!, row.cells[0]!)
    const added = units.filter((marked) => marked.mark === 'added').length
    if (added) parts.push({ tone: 'added', text: `+ ${row.name}${added > 1 ? ` ×${added}` : ''}` })
    if (removed.length) parts.push({ tone: 'removed', text: `− ${row.name}${removed.length > 1 ? ` ×${removed.length}` : ''}` })
    for (const marked of units)
      if (marked.mark === 'changed') {
        const { models } = marked.change
        const [first] = changedParts(marked.from, marked.unit, marked.change)
        const text = models ? `${models.from} → ${models.to} models` : first ? `${first.was || 'none'} → ${first.now || 'none'}` : ''
        parts.push({ tone: 'changed', text: `${row.name} ${text}`.trim() })
      }
  }
  return parts
}

const TONE = { added: 'text-achieved', removed: 'text-destructive', changed: 'text-info' }

function Summary({ comparison, index }: { comparison: Comparison; index: number }) {
  const member = comparison.members[index]!
  if (!index) return <span className="text-faint">The list the others were made from</span>
  if (!member.compared || !comparison.members[0]!.compared)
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

/** Whether a variant's name is the player's own rather than the one it was made with; the base's name is the group's. */
const renamed = (variants: readonly RosterVariant[], index: number) =>
  index > 0 &&
  variants[index]!.name !==
    variantName(
      variants[0]!.name,
      variants.slice(0, index).map((variant) => variant.name),
    )

/** The group's lists, each with its points and what it changes from the base; choosing one shows it. */
function VariantList({
  variants,
  comparison,
  selected,
  onSelect,
}: {
  variants: readonly RosterVariant[]
  comparison: Comparison | null
  selected: string
  onSelect: (id: string) => void
}) {
  return (
    <nav aria-label="Variants" className="divide-y divide-edge">
      {variants.map((variant, index) => (
        <button
          key={variant.id}
          type="button"
          aria-pressed={variant.id === selected}
          onClick={() => onSelect(variant.id)}
          className="block w-full border-l-3 border-transparent px-3 py-2 text-left hover:bg-raised aria-pressed:border-parchment aria-pressed:bg-raised"
        >
          <span className="flex items-baseline justify-between gap-2">
            <span className="text-sm font-semibold text-bone">{memberLabel(index)}</span>
            <Points member={comparison?.members.find((member) => member.id === variant.id)} />
          </span>
          {renamed(variants, index) ? <span className="block truncate text-xs text-dim">{variant.name || 'Unnamed roster'}</span> : null}
          {comparison ? (
            <span className="mt-1 line-clamp-2 block text-xs">
              <Summary comparison={comparison} index={index} />
            </span>
          ) : null}
        </button>
      ))}
    </nav>
  )
}

const MARK = {
  same: '',
  added: 'border-l-achieved bg-achieved/10',
  removed: 'border-l-destructive bg-destructive/10',
  changed: 'border-l-info bg-info/10',
}
const TAG = { added: 'bg-achieved text-void', removed: 'bg-destructive text-void', changed: 'bg-info text-void' }
const TAG_NAME = { added: 'Added', removed: 'Removed', changed: 'Changed' }

type Mark = keyof typeof MARK

/** A unit as the editor's shelves arrange it, with its mark against the comparison list. */
type MarkedCard = {
  key: number | string
  attachedTo?: number | string
  attaches?: 'leader' | 'support'
  group: UnitGroup
  name: string
  warlord: boolean
  unit: ComparedUnit
  mark: Mark
  from?: ComparedUnit
  change?: LoadoutChange
}

const placed = (unit: ComparedUnit) => ({
  attachedTo: unit.place.attachedTo ?? undefined,
  attaches: unit.place.attaches ?? undefined,
  warlord: unit.warlord,
})

/**
 * The chosen list's units as cards the editor's shelves take, in the list's order, each marked against the comparison
 * list, followed by the comparison list's units it lacks. A removed unit stays joined to the unit it led only when that
 * unit was removed too; the units still on the list keep their own places.
 */
function markedCards(comparison: Comparison, shown: number, against: number | null): MarkedCard[] {
  const cards: MarkedCard[] = []
  const removed: MarkedCard[] = []
  for (const row of comparison.rows) {
    const named = { group: row.group, name: row.name }
    if (against === null) {
      for (const unit of row.cells[shown]!) cards.push({ ...named, ...placed(unit), key: unit.place.position, unit, mark: 'same' })
      continue
    }
    const marked = compareCell(row.cells[shown]!, row.cells[against]!)
    for (const { unit, ...mark } of marked.units) cards.push({ ...named, ...placed(unit), ...mark, key: unit.place.position, unit })
    for (const unit of marked.removed)
      removed.push({ ...named, ...placed(unit), key: `removed:${unit.place.position}`, unit, mark: 'removed' })
  }
  const removedKeys = new Set(removed.map((card) => card.key))
  return [
    ...cards.toSorted((left, right) => Number(left.key) - Number(right.key)),
    ...removed.map((card) => {
      const host = card.attachedTo === undefined ? undefined : `removed:${card.attachedTo}`
      return { ...card, attachedTo: host !== undefined && removedKeys.has(host) ? host : undefined }
    }),
  ]
}

function UnitRow({ card, joined = false }: { card: MarkedCard; joined?: boolean }) {
  const struck = card.mark === 'removed' && 'line-through opacity-75'
  return (
    <div className={cn('flex justify-between gap-3 rounded-md border-l-3 border-transparent px-2 py-1.5', MARK[card.mark])}>
      <span className="min-w-0">
        <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
          {joined && card.attaches ? (
            <span className={cn(OUTLINE_TAG, 'border-runner text-dim')}>{card.attaches === 'leader' ? 'Leader' : 'Support'}</span>
          ) : null}
          <span className={cn('font-semibold text-bone', struck)}>{card.name}</span>
          {card.mark === 'same' ? null : (
            <span className={cn('rounded-sm px-1.5 text-3xs font-bold', TAG[card.mark])}>{TAG_NAME[card.mark]}</span>
          )}
        </span>
        <span className={cn('block text-xs text-dim', struck)}>{unitLine(card.unit)}</span>
        {card.from && card.change ? (
          <span className="mt-0.5 block space-y-0.5 text-xs">
            {changedParts(card.from, card.unit, card.change).map((part) => (
              <span key={`${part.was}>${part.now}`} className="block">
                {part.was ? <s className="text-destructive">{part.was}</s> : <span className="text-faint">none</span>}
                <span className="text-faint"> → </span>
                {part.now ? <span className="text-achieved">{part.now}</span> : <span className="text-faint">none</span>}
              </span>
            ))}
          </span>
        ) : null}
      </span>
      <span className={cn('readout shrink-0 text-sm text-bone', struck)}>{card.unit.points}</span>
    </div>
  )
}

/**
 * The chosen list in full, shelved and ordered as the editor shows it with the same arrangement, each unit marked against
 * the comparison list.
 */
function MarkedList({
  comparison,
  shown,
  against,
  arrangement,
}: {
  comparison: Comparison
  shown: number
  against: number | null
  arrangement: ShelfArrangement
}) {
  const comparing = against !== null && against !== shown && comparison.members[shown]!.compared && comparison.members[against]!.compared
  const shelves = rosterShelves(markedCards(comparison, shown, comparing ? against : null), arrangement)
  return (
    <div className="space-y-4">
      {shelves.map((shelf) => (
        <section key={shelf.id}>
          <h3 className="mb-1 text-sm font-semibold text-bone">{shelf.plural}</h3>
          <ul className="space-y-0.5">
            {shelf.entries.map(([host, ...joined]) => (
              <li key={host!.key}>
                <UnitRow card={host!} />
                {joined.length ? (
                  <ul className="ml-3 space-y-0.5 border-l border-edge pl-3">
                    {joined.map((card) => (
                      <li key={card.key}>
                        <UnitRow card={card} joined />
                      </li>
                    ))}
                  </ul>
                ) : null}
              </li>
            ))}
          </ul>
        </section>
      ))}
      {comparing ? (
        <p className="text-xs text-dim">
          Everything without a mark is the same as {against ? memberLabel(against).toLowerCase() : 'the base'}.
        </p>
      ) : null}
      {!comparison.members[shown]!.compared ? (
        <p className="text-xs text-dim">The current army data can't build every unit in this list, so it isn't compared.</p>
      ) : null}
    </div>
  )
}

/** This list's changes from its base as the device holds them, for when the whole group cannot be compared. */
function Offline({ differences, setup }: { differences: NamedRosterDifferences | null; setup: VariantSetup }) {
  return (
    <div className="space-y-3">
      <p className="text-sm text-dim">Comparing with another list needs a connection.</p>
      {differences ? (
        <section className="space-y-2">
          <h3 className="text-xs text-dim">
            Changes from <span className="font-semibold text-bone">{differences.baseName}</span>
          </h3>
          <RosterDifferenceChips differences={differences} setup={setup} />
          {differences.added.length || differences.removed.length ? <RosterDifferenceList differences={differences} /> : null}
        </section>
      ) : null}
    </div>
  )
}

/**
 * The variant group as a version history: every list on the side with what it changes from the base, and the chosen one in
 * full, its units marked against the list it is compared with, the base until the player picks another.
 */
export function VariantHistory({
  current,
  variants,
  differences,
  setup,
  arrangement,
  hold,
}: {
  current: string
  variants: readonly RosterVariant[]
  differences: NamedRosterDifferences | null
  setup: VariantSetup
  /** How the editor arranges the list, which the chosen list is drawn in too. */
  arrangement: ShelfArrangement
  hold: boolean
}) {
  const { data: comparison, isPending, isError } = useQuery(rosterVariantComparisonQuery(current))
  const unavailable = !comparison && (isError || (isPending && isOffline()))
  const [selected, setSelected] = useState(current)
  const [against, setAgainst] = useState(variants[0]!.id)
  const [marks, setMarks] = useState(true)
  const marksId = useId()
  const shown = Math.max(
    0,
    variants.findIndex((variant) => variant.id === selected),
  )
  const reference = variants.findIndex((variant) => variant.id === against)
  const name = variants[shown]!.name || 'Unnamed roster'
  // The members come in the group's order, as the variants do; a list made or removed since keeps the view to what both hold.
  const aligned = comparison && comparison.members.length === variants.length ? comparison : null
  return (
    <DialogContent size="lg" fill>
      <DialogHeader className="space-y-2">
        <DialogTitle className="truncate">{name}</DialogTitle>
        <DialogDescription className="sr-only">
          Every list in this variant group, and the chosen one marked against another.
        </DialogDescription>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-dim">
          {unavailable ? null : (
            <>
              <span className="flex items-center gap-2">
                Compared with
                <Select
                  items={variants.map((variant, index) => ({ value: variant.id, label: memberLabel(index) }))}
                  value={against}
                  onValueChange={(value) => value && setAgainst(value)}
                >
                  <SelectTrigger size="sm" aria-label="Compared with">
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
                <Switch id={marksId} checked={marks} onCheckedChange={setMarks} />
                <label htmlFor={marksId}>Show changes</label>
              </span>
            </>
          )}
          <Link
            to="/rosters/$id"
            params={{ id: variants[shown]!.id }}
            aria-disabled={hold || undefined}
            onClick={(event: MouseEvent) => {
              if (hold) event.preventDefault()
            }}
            className={buttonVariants({ size: 'sm', className: 'ml-auto' })}
          >
            Open {memberLabel(shown).toLowerCase()}
          </Link>
        </div>
      </DialogHeader>
      <DialogBody className="grid-cols-1 gap-0 p-0 sm:grid-cols-[minmax(0,1fr)_16rem] sm:overflow-hidden">
        <aside className="border-b border-edge sm:order-last sm:overflow-y-auto sm:border-b-0 sm:border-l">
          <h3 className="px-3 pt-3 pb-1 text-sm font-semibold text-bone">Variants</h3>
          <VariantList variants={variants} comparison={aligned} selected={variants[shown]!.id} onSelect={setSelected} />
        </aside>
        <div className="min-w-0 p-4 sm:overflow-y-auto">
          {aligned ? (
            <MarkedList comparison={aligned} shown={shown} against={marks && reference >= 0 ? reference : null} arrangement={arrangement} />
          ) : unavailable ? (
            variants[shown]!.id === current ? (
              <Offline differences={differences} setup={setup} />
            ) : (
              <p className="text-sm text-dim">Connect to see this list.</p>
            )
          ) : (
            <div className="space-y-2" aria-busy>
              <Skeleton className="h-5 w-2/3" />
              <Skeleton className="h-5 w-1/2" />
              <Skeleton className="h-5 w-3/4" />
            </div>
          )}
        </div>
      </DialogBody>
    </DialogContent>
  )
}
