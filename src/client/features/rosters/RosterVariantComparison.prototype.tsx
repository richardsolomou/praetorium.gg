/**
 * PROTOTYPE, throw away.
 *
 * Three variants of how a player compares every list in a variant group with every other one, not only with the
 * base, on both surfaces: the roster editor's header (`ListBuilder`) and a variant group's card in the roster
 * library (`RosterLibraryPage`). Switch with `?variant=A|B|C|off` or the floating bar; `off` is today's UI.
 * Development builds only.
 *
 * Data: real. Every list in the group comes from the dev-only server read
 * `src/server/functions/rosterVariantGroup.prototype.ts`, which prices each list and returns one row per datasheet,
 * because the client today holds only the other lists' names and each variant's differences from its base.
 *
 * - A, Whole-group table: one matrix, a row per datasheet and a column per list, any column as the reference.
 * - B, Side-by-side lists: each list read as a list, in columns, each unit marked against a chosen list.
 * - C, Datasheet diff list: only the datasheets that differ, each with a numbered badge per list.
 */
import { Link } from '@tanstack/react-router'
import { ArrowLeftRight, Columns3, Layers, Table2 } from 'lucide-react'
import { type MouseEvent, type ReactNode, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from '@/components/ui/popover'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { cn } from '@/lib/utils'
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from '../../components/Dialog'
import { DisclosureChevron } from '../../components/DisclosureChevron'
import { PROTOTYPES_ON, PrototypeSwitcher, usePrototypeVariant } from '../../components/PrototypeSwitcher.prototype'
import { Skeleton } from '@/components/ui/skeleton'
import { GROUPS } from '../../unitGroups'
import type { RosterVariant } from './RosterVariantMenu'
import {
  VARIANT_PROTOTYPES,
  type VariantGroupData,
  type VariantRow,
  cellChange,
  modelsOf,
  pairOf,
  sameEverywhere,
  unitLine,
  useVariantGroup,
} from './variantComparison.prototype'

const shelfName = (id: string) => GROUPS.find((group) => group.id === id)?.plural ?? 'Other datasheets'
const SEGMENT =
  'rounded-none px-3 font-semibold text-dim hover:bg-transparent hover:text-bone aria-pressed:bg-raised aria-pressed:text-bone aria-pressed:shadow-[inset_0_-2px_0_var(--color-parchment)]'
/** A cell that differs from the reference: Chart Blue is secondary information, and the words beside it say how. */
const DIFFERS = 'bg-info/12 text-bone'

export function VariantPrototypeSwitcher() {
  return PROTOTYPES_ON ? <PrototypeSwitcher variants={VARIANT_PROTOTYPES} /> : null
}

/** Which prototype the page shows, or null for today's UI. */
function useVariantKey() {
  const key = usePrototypeVariant(VARIANT_PROTOTYPES)
  return PROTOTYPES_ON && key !== 'off' ? key : null
}

function ListLink({ id, children, className, hold }: { id: string; children: ReactNode; className?: string; hold?: boolean }) {
  return (
    <Link
      to="/rosters/$id"
      params={{ id }}
      search={(previous: Record<string, unknown>) => ({ variant: previous.variant })}
      aria-disabled={hold || undefined}
      onClick={(event: MouseEvent) => {
        if (hold) event.preventDefault()
      }}
      className={className}
    >
      {children}
    </Link>
  )
}

function Points({ member, className }: { member: VariantGroupData['members'][number]; className?: string }) {
  return (
    <span className={cn('figure text-base leading-none text-bone', className)}>
      {member.points ?? '—'}
      <span className="text-xs text-faint">/{member.limit}</span>
    </span>
  )
}

const ListNumber = ({ index, current, ghost }: { index: number; current?: boolean; ghost?: boolean }) => (
  <span className={cn('part-tag', ghost && 'part-tag-ghost', current && 'bg-parchment text-parchment-ink')}>{index + 1}</span>
)

function Loading() {
  return (
    <div className="space-y-2 p-3">
      <Skeleton className="h-5 w-2/3" />
      <Skeleton className="h-5 w-1/2" />
      <Skeleton className="h-5 w-3/4" />
    </div>
  )
}

// ---------------------------------------------------------------------------------------------------------------
// Editor

/** The editor header's variant control, per prototype; `today` is the existing popover. */
export function EditorVariantsPrototype({
  current,
  variants,
  disabled,
  today,
}: {
  current: string
  variants: readonly RosterVariant[]
  disabled: boolean
  today: ReactNode
}) {
  const key = useVariantKey()
  if (!key || variants.length < 2) return today
  if (key === 'A') return <EditorTableA current={current} variants={variants} disabled={disabled} />
  if (key === 'B') return <EditorColumnsB current={current} variants={variants} disabled={disabled} />
  return <EditorDiffListC current={current} variants={variants} disabled={disabled} />
}

/** A: a labelled header button opens the whole group as one table. */
function EditorTableA({ current, variants, disabled }: { current: string; variants: readonly RosterVariant[]; disabled: boolean }) {
  const position = variants.findIndex((variant) => variant.id === current)
  return (
    <Dialog>
      <DialogTrigger render={<Button variant="ghost" size="sm" aria-label="Compare variants" className="gap-1.5 font-semibold" />}>
        <Table2 />
        <span className="readout">
          {position + 1} of {variants.length}
        </span>
      </DialogTrigger>
      <GroupTableDialog id={current} current={current} hold={disabled} />
    </Dialog>
  )
}

function GroupTableDialog({ id, current, hold }: { id: string; current: string | null; hold?: boolean }) {
  const { data, isPending } = useVariantGroup(id)
  return (
    <DialogContent size="lg" fill>
      <DialogHeader>
        <DialogTitle>Compare variants</DialogTitle>
        <DialogDescription className="text-sm text-dim">
          {data
            ? `${data.members.length} lists in this group. Cells that differ from the reference list are marked.`
            : 'Loading the group…'}
        </DialogDescription>
      </DialogHeader>
      <DialogBody className="p-0">{isPending || !data ? <Loading /> : <GroupTable data={data} current={current} hold={hold} />}</DialogBody>
    </DialogContent>
  )
}

function GroupTable({ data, current, hold }: { data: VariantGroupData; current: string | null; hold?: boolean }) {
  const [reference, setReference] = useState(current ?? data.members[0]!.id)
  const [show, setShow] = useState<'differences' | 'everything'>('differences')
  const at = Math.max(
    0,
    data.members.findIndex((member) => member.id === reference),
  )
  const rows = show === 'everything' ? data.rows : data.rows.filter((row) => !sameEverywhere(row))
  const hidden = data.rows.length - rows.length
  const setupRows: { label: string; value: (member: VariantGroupData['members'][number]) => string }[] = [
    { label: 'Detachment', value: (member) => member.detachments.join(' + ') || '—' },
    { label: 'Disposition', value: (member) => member.disposition ?? '—' },
    { label: 'Units', value: (member) => String(member.unitCount) },
  ]
  const shelves = GROUPS.flatMap(({ id }) => {
    const shelf = rows.filter((row) => row.group === id)
    return shelf.length ? [{ id, rows: shelf }] : []
  })
  const sticky = 'sticky left-0 z-10 bg-panel'
  return (
    <div className="flex min-h-0 flex-col">
      <div className="flex flex-wrap items-center gap-3 border-b border-edge px-4 py-2">
        <ToggleGroup
          value={[show]}
          onValueChange={(value) => value[0] && setShow(value[0] as typeof show)}
          size="sm"
          spacing={0}
          aria-label="Rows"
          className="shadow-[inset_0_0_0_1px_var(--color-edge)]"
        >
          <ToggleGroupItem value="differences" className={SEGMENT}>
            Differences
          </ToggleGroupItem>
          <ToggleGroupItem value="everything" className={SEGMENT}>
            Every datasheet
          </ToggleGroupItem>
        </ToggleGroup>
        <span className="text-xs text-dim">
          Compared with <span className="font-semibold text-bone">{data.members[at]!.name}</span>. Tap a list's number to compare with it.
        </span>
      </div>
      <div className="min-h-0 overflow-auto">
        <table className="w-max min-w-full border-separate border-spacing-0 text-sm">
          <thead>
            <tr>
              <th className={cn(sticky, 'top-0 z-20 min-w-40 border-b border-edge px-3 py-2 text-left align-bottom text-xs text-dim')}>
                Datasheet
              </th>
              {data.members.map((member, index) => (
                <th
                  key={member.id}
                  className={cn(
                    'sticky top-0 z-10 min-w-36 border-b border-edge bg-panel px-3 py-2 text-left align-bottom font-normal',
                    member.id === current && 'shadow-[inset_0_3px_0_var(--color-parchment)]',
                  )}
                >
                  <span className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setReference(member.id)}
                      aria-pressed={index === at}
                      aria-label={`Compare with ${member.name}`}
                      className="rounded-full"
                    >
                      <ListNumber index={index} ghost={index !== at} />
                    </button>
                    {member.base ? <span className="text-2xs text-faint">Base</span> : null}
                    {member.id === current ? <span className="text-2xs text-parchment">Open</span> : null}
                  </span>
                  <ListLink id={member.id} hold={hold} className="mt-1 block max-w-44 truncate font-semibold text-bone hover:underline">
                    {member.name}
                  </ListLink>
                  <Points member={member} className="mt-1 block" />
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {setupRows.map((setup) => (
              <tr key={setup.label}>
                <th scope="row" className={cn(sticky, 'border-b border-edge px-3 py-1.5 text-left text-xs font-medium text-dim')}>
                  {setup.label}
                </th>
                {data.members.map((member, index) => {
                  const value = setup.value(member)
                  const differs = value !== setup.value(data.members[at]!)
                  return (
                    <td
                      key={member.id}
                      className={cn(
                        'max-w-44 border-b border-edge px-3 py-1.5 text-xs whitespace-normal',
                        differs && index !== at && DIFFERS,
                      )}
                    >
                      {value}
                    </td>
                  )
                })}
              </tr>
            ))}
            {shelves.map((shelf) => (
              <ShelfRows key={shelf.id} shelf={shelf} at={at} sticky={sticky} />
            ))}
          </tbody>
        </table>
        {hidden ? (
          <p className="px-4 py-3 text-xs text-dim">
            {hidden} {hidden === 1 ? 'datasheet is' : 'datasheets are'} the same in every list.{' '}
            <button type="button" className="quiet-link text-info" onClick={() => setShow('everything')}>
              Show them
            </button>
          </p>
        ) : null}
      </div>
    </div>
  )
}

function ShelfRows({ shelf, at, sticky }: { shelf: { id: string; rows: VariantRow[] }; at: number; sticky: string }) {
  const [open, setOpen] = useState<string | null>(null)
  return (
    <>
      <tr>
        <th colSpan={1} className={cn(sticky, 'px-3 pt-4 pb-1 text-left text-sm font-semibold text-bone')}>
          {shelfName(shelf.id)}
        </th>
        <td colSpan={shelf.rows[0]!.cells.length} />
      </tr>
      {shelf.rows.map((row) => (
        <tr key={row.key} className="cursor-pointer hover:bg-raised/60" onClick={() => setOpen(open === row.key ? null : row.key)}>
          <th scope="row" className={cn(sticky, 'border-b border-edge px-3 py-1.5 text-left align-top font-medium text-bone')}>
            <span className="flex items-start gap-1">
              <DisclosureChevron open={open === row.key} className="mt-0.5" />
              <span className="max-w-48 whitespace-normal">{row.name}</span>
            </span>
          </th>
          {row.cells.map((cell, index) => {
            const change = index === at ? 'same' : cellChange(cell, row.cells[at]!)
            const delta = cell.count - row.cells[at]!.count
            return (
              <td key={index} className={cn('border-b border-edge px-3 py-1.5 align-top', change !== 'same' && DIFFERS)}>
                {cell.count ? (
                  <span className="flex items-baseline gap-1.5">
                    <span className="figure text-base">×{cell.count}</span>
                    <span className="text-xs text-dim">{modelsOf(cell)}</span>
                    <span className="readout ml-auto text-xs text-faint">{cell.points}</span>
                  </span>
                ) : (
                  <span className="text-faint">—</span>
                )}
                {change === 'count' ? (
                  <span className="block text-2xs font-semibold text-info">
                    {delta > 0 ? `+${delta}` : `−${-delta}`} {Math.abs(delta) === 1 ? 'unit' : 'units'}
                  </span>
                ) : change === 'loadout' ? (
                  <span className="block text-2xs font-semibold text-info">Loadout differs</span>
                ) : null}
                {open === row.key && cell.units.length ? (
                  <ul className="mt-1 max-w-52 space-y-1 text-2xs whitespace-normal text-dim">
                    {cell.units.map((unit, unitIndex) => (
                      <li key={unitIndex}>{unitLine(unit)}</li>
                    ))}
                  </ul>
                ) : null}
              </td>
            )
          })}
        </tr>
      ))}
    </>
  )
}

/** B: the group as numbered tabs right in the header, and a button that lays every list out side by side. */
function EditorColumnsB({ current, variants, disabled }: { current: string; variants: readonly RosterVariant[]; disabled: boolean }) {
  return (
    <span className="flex items-center gap-1">
      <nav aria-label="Variants" className="flex items-center rounded-lg shadow-[inset_0_0_0_1px_var(--color-edge)]">
        {variants.map((variant, index) => (
          <Tooltip key={variant.id}>
            <TooltipTrigger
              render={
                <ListLink
                  id={variant.id}
                  hold={disabled}
                  className={cn(
                    'readout grid h-7 min-w-7 place-items-center px-2 text-sm font-semibold text-dim hover:text-bone',
                    variant.id === current && 'bg-raised text-bone shadow-[inset_0_-2px_0_var(--color-parchment)]',
                  )}
                >
                  {index + 1}
                </ListLink>
              }
            />
            <TooltipContent>{variant.name || 'Unnamed roster'}</TooltipContent>
          </Tooltip>
        ))}
      </nav>
      <Dialog>
        <DialogTrigger render={<Button variant="ghost" size="icon-sm" aria-label="Lists side by side" />}>
          <Columns3 />
        </DialogTrigger>
        <SideBySideDialog id={current} current={current} hold={disabled} />
      </Dialog>
    </span>
  )
}

function SideBySideDialog({ id, current, hold }: { id: string; current: string | null; hold?: boolean }) {
  const { data, isPending } = useVariantGroup(id)
  return (
    <DialogContent size="lg" fill>
      <DialogHeader>
        <DialogTitle>Lists side by side</DialogTitle>
        <DialogDescription className="text-sm text-dim">Each list as it reads, marked against the one you choose.</DialogDescription>
      </DialogHeader>
      <DialogBody className="p-0">{isPending || !data ? <Loading /> : <SideBySide data={data} current={current} hold={hold} />}</DialogBody>
    </DialogContent>
  )
}

function SideBySide({ data, current, hold }: { data: VariantGroupData; current: string | null; hold?: boolean }) {
  const [reference, setReference] = useState(data.members[0]!.id)
  const at = Math.max(
    0,
    data.members.findIndex((member) => member.id === reference),
  )
  return (
    <div className="flex min-h-0 flex-col">
      <div className="flex flex-wrap items-center gap-2 border-b border-edge px-4 py-2 text-xs text-dim">
        <span>Mark against</span>
        <ToggleGroup
          value={[reference]}
          onValueChange={(value) => value[0] && setReference(value[0])}
          size="sm"
          spacing={0}
          aria-label="Mark against"
          className="shadow-[inset_0_0_0_1px_var(--color-edge)]"
        >
          {data.members.map((member, index) => (
            <ToggleGroupItem key={member.id} value={member.id} className={SEGMENT}>
              {index + 1}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
        <span className="truncate font-semibold text-bone">{data.members[at]!.name}</span>
      </div>
      <div className="flex min-h-0 snap-x snap-mandatory divide-x divide-edge overflow-x-auto">
        {data.members.map((member, column) => (
          <section key={member.id} className="w-[min(20rem,85vw)] shrink-0 snap-start overflow-y-auto">
            <header
              className={cn(
                'sticky top-0 z-10 border-b border-edge bg-panel px-3 py-2',
                member.id === current && 'shadow-[inset_0_3px_0_var(--color-parchment)]',
              )}
            >
              <span className="flex items-center gap-1.5">
                <ListNumber index={column} ghost={column !== at} />
                {member.base ? <span className="text-2xs text-faint">Base</span> : null}
                <Points member={member} className="ml-auto" />
              </span>
              <ListLink id={member.id} hold={hold} className="mt-1 block truncate font-semibold text-bone hover:underline">
                {member.name}
              </ListLink>
              <span className={cn('mt-0.5 block truncate text-xs text-dim')}>
                {member.detachments.join(' + ') || 'No detachment'}
                {member.disposition ? ` · ${member.disposition}` : ''}
              </span>
              {column !== at ? <PairLine data={data} from={data.members[at]!.id} to={member.id} /> : null}
            </header>
            <ListColumn data={data} column={column} at={at} />
          </section>
        ))}
      </div>
    </div>
  )
}

function PairLine({ data, from, to }: { data: VariantGroupData; from: string; to: string }) {
  const pair = pairOf(data, from, to)
  if (!pair) return null
  const parts = [
    pair.added ? `+${pair.added} ${pair.added === 1 ? 'unit' : 'units'}` : null,
    pair.removed ? `−${pair.removed} ${pair.removed === 1 ? 'unit' : 'units'}` : null,
    pair.loadouts ? `${pair.loadouts} ${pair.loadouts === 1 ? 'loadout' : 'loadouts'}` : null,
    pair.setup.filter((part) => part !== 'size').length ? 'setup' : null,
  ].filter(Boolean)
  return <span className="mt-1 block text-2xs font-semibold text-info">{parts.length ? parts.join(' · ') : 'Same as the marked list'}</span>
}

function ListColumn({ data, column, at }: { data: VariantGroupData; column: number; at: number }) {
  const shelves = GROUPS.flatMap(({ id, plural }) => {
    const rows = data.rows.filter((row) => row.group === id && row.cells[column]!.count)
    return rows.length ? [{ id, plural, rows }] : []
  })
  const dropped = column === at ? [] : data.rows.filter((row) => !row.cells[column]!.count && row.cells[at]!.count)
  return (
    <div className="px-3 pb-6">
      {shelves.map((shelf) => (
        <section key={shelf.id}>
          <h3 className="pt-3 pb-1 text-sm font-semibold text-bone">{shelf.plural}</h3>
          <ul className="divide-y divide-edge">
            {shelf.rows.flatMap((row) =>
              row.cells[column]!.units.map((unit, unitIndex) => {
                const reference = row.cells[at]!
                const change = column === at ? 'same' : cellChange(row.cells[column]!, reference)
                const isNew = column !== at && unitIndex >= reference.count
                return (
                  <li key={`${row.key}:${unitIndex}`} className={cn('py-1.5', (isNew || change === 'loadout') && DIFFERS, 'px-1')}>
                    <span className="flex items-baseline gap-2">
                      {isNew ? <span className="text-achieved">+</span> : null}
                      <span className="min-w-0 flex-1 truncate font-medium text-bone">{row.name}</span>
                      <span className="chip">{unit.points}</span>
                    </span>
                    <span className="block text-2xs text-dim">{unitLine(unit)}</span>
                    {!isNew && change === 'loadout' ? (
                      <span className="block text-2xs font-semibold text-info">Loadout differs</span>
                    ) : null}
                  </li>
                )
              }),
            )}
          </ul>
        </section>
      ))}
      {dropped.length ? (
        <section>
          <h3 className="pt-3 pb-1 text-sm font-semibold text-dim">Not taken here</h3>
          <ul className="space-y-1 text-sm">
            {dropped.map((row) => (
              <li key={row.key} className="flex gap-2 text-dim">
                <span className="text-destructive">−</span>
                <span className="line-through">
                  {row.name}
                  {row.cells[at]!.count > 1 ? ` ×${row.cells[at]!.count}` : ''}
                </span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  )
}

/** C: today's popover, but it shows only where the group differs, a numbered badge per list on each datasheet. */
function EditorDiffListC({ current, variants, disabled }: { current: string; variants: readonly RosterVariant[]; disabled: boolean }) {
  const position = variants.findIndex((variant) => variant.id === current) + 1
  const [open, setOpen] = useState(false)
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger render={<Button variant="ghost" size="icon-sm" aria-label={`Variant ${position} of ${variants.length}`} />}>
        <Layers />
      </PopoverTrigger>
      <PopoverContent align="end" className="max-h-[min(36rem,80dvh)] w-[min(26rem,calc(100vw-1rem))] gap-0 overflow-y-auto p-0">
        <PopoverTitle className="sr-only">Variants</PopoverTitle>
        {open ? <DiffList id={current} current={current} hold={disabled} /> : null}
      </PopoverContent>
    </Popover>
  )
}

function DiffList({ id, current, hold, compact = false }: { id: string; current: string | null; hold?: boolean; compact?: boolean }) {
  const { data, isPending } = useVariantGroup(id)
  if (isPending || !data) return <Loading />
  const at = Math.max(
    0,
    data.members.findIndex((member) => member.id === current),
  )
  const differing = data.rows.filter((row) => !sameEverywhere(row))
  const same = data.rows.length - differing.length
  const setup = [
    { label: 'Detachment', value: (member: VariantGroupData['members'][number]) => member.detachments.join(' + ') || '—' },
    { label: 'Disposition', value: (member: VariantGroupData['members'][number]) => member.disposition ?? '—' },
  ].filter((row) => new Set(data.members.map(row.value)).size > 1)
  return (
    <div>
      {compact ? null : (
        <nav aria-label="Variants" className="border-b border-edge p-1">
          {data.members.map((member, index) => (
            <ListLink
              key={member.id}
              id={member.id}
              hold={hold}
              className={cn('flex items-center gap-2 rounded-md px-2 py-1.5 text-sm hover:bg-raised', member.id === current && 'text-bone')}
            >
              <ListNumber index={index} current={member.id === current} />
              <span className="min-w-0 flex-1 truncate">{member.name}</span>
              {member.base ? <span className="text-2xs text-faint">Base</span> : null}
              <Points member={member} />
            </ListLink>
          ))}
        </nav>
      )}
      <section className={compact ? 'px-3 pb-3' : 'p-3'}>
        {compact ? null : (
          <h3 className="mb-2 text-xs font-semibold text-bone">
            Where they differ <span className="font-normal text-faint">{differing.length + setup.length}</span>
          </h3>
        )}
        <ul className="divide-y divide-edge">
          {setup.map((row) => (
            <li key={row.label} className="py-1.5">
              <span className="block text-xs text-dim">{row.label}</span>
              <span className="mt-1 flex flex-wrap gap-1">
                {data.members.map((member, index) => (
                  <Badge key={member.id} index={index} current={index === at} differs={row.value(member) !== row.value(data.members[at]!)}>
                    {row.value(member)}
                  </Badge>
                ))}
              </span>
            </li>
          ))}
          {differing.map((row) => (
            <li key={row.key} className="py-1.5">
              <span className="block text-sm font-medium text-bone">{row.name}</span>
              <span className="mt-1 flex flex-wrap gap-1">
                {row.cells.map((cell, index) => {
                  const change = cellChange(cell, row.cells[at]!)
                  return (
                    <Tooltip key={index}>
                      <TooltipTrigger
                        render={
                          <Badge index={index} current={index === at} differs={index !== at && change !== 'same'}>
                            {cell.count ? `×${cell.count}` : '—'}
                            {index !== at && change === 'loadout' ? <span className="text-info"> loadout</span> : null}
                          </Badge>
                        }
                      />
                      <TooltipContent side="bottom" className="block max-w-72">
                        <span className="block font-semibold">{data.members[index]!.name}</span>
                        {cell.units.length ? (
                          <ul className="mt-1 space-y-0.5">
                            {cell.units.map((unit, unitIndex) => (
                              <li key={unitIndex}>{unitLine(unit)}</li>
                            ))}
                          </ul>
                        ) : (
                          <span className="block">Not taken</span>
                        )}
                      </TooltipContent>
                    </Tooltip>
                  )
                })}
              </span>
            </li>
          ))}
        </ul>
        {same ? (
          <p className="mt-2 text-xs text-dim">
            {same} other {same === 1 ? 'datasheet is' : 'datasheets are'} the same in every list.
          </p>
        ) : null}
      </section>
    </div>
  )
}

function Badge({
  index,
  current,
  differs,
  children,
  ...props
}: { index: number; current: boolean; differs: boolean; children: ReactNode } & Record<string, unknown>) {
  return (
    <span
      {...props}
      className={cn(
        'inline-flex max-w-full items-center gap-1 rounded-md border border-runner py-px pr-1.5 pl-0.5 text-2xs text-dim',
        current && 'border-parchment',
        differs && 'border-info/70 bg-info/20 text-bone',
      )}
    >
      <span className={cn('part-tag h-4 min-w-4 px-1', current && 'bg-parchment text-parchment-ink')}>{index + 1}</span>
      <span className="readout min-w-0 truncate">{children}</span>
    </span>
  )
}

// ---------------------------------------------------------------------------------------------------------------
// Library

/** A variant group's card in the library, per prototype; `today` is the existing card. */
export function LibraryGroupPrototype({
  headId,
  headRow,
  variantRows,
  today,
}: {
  headId: string
  headRow: ReactNode
  variantRows: ReactNode[]
  today: ReactNode
}) {
  const key = useVariantKey()
  if (!key) return today
  return (
    <div data-roster-group={headId}>
      {key === 'A' ? (
        <LibraryTableA headId={headId} headRow={headRow} variantRows={variantRows} />
      ) : key === 'B' ? (
        <LibraryLanesB headId={headId} headRow={headRow} />
      ) : (
        <LibraryDiffC headId={headId} headRow={headRow} />
      )}
    </div>
  )
}

/** A: today's rows kept, with one way into the whole-group table at the foot of the card. */
function LibraryTableA({ headId, headRow, variantRows }: { headId: string; headRow: ReactNode; variantRows: ReactNode[] }) {
  return (
    <>
      {headRow}
      {variantRows}
      <Dialog>
        <DialogTrigger
          render={
            <button
              type="button"
              className="flex w-full items-center gap-2 py-1.5 pl-12 text-left text-xs font-semibold text-info hover:bg-raised hover:text-bone"
            />
          }
        >
          <Table2 className="size-3.5" />
          Compare all {variantRows.length + 1} lists
        </DialogTrigger>
        <GroupTableDialog id={headId} current={null} />
      </Dialog>
    </>
  )
}

/** B: the base's row, then every list in the group as a lane side by side, each with what it changes from the base. */
function LibraryLanesB({ headId, headRow }: { headId: string; headRow: ReactNode }) {
  const { data, isPending } = useVariantGroup(headId)
  return (
    <>
      {headRow}
      {isPending || !data ? (
        <Skeleton className="mx-3 my-2 h-16" />
      ) : (
        <div className="ml-12 flex snap-x divide-x divide-edge overflow-x-auto border-t border-edge">
          {data.members.map((member, index) => {
            const onlyHere = data.rows.filter((row) => row.cells[index]!.count > row.cells[0]!.count)
            const dropped = data.rows.filter((row) => row.cells[index]!.count < row.cells[0]!.count)
            const pair = index ? pairOf(data, data.members[0]!.id, member.id) : null
            return (
              <ListLink key={member.id} id={member.id} className="w-56 shrink-0 snap-start px-3 py-2 hover:bg-raised">
                <span className="flex items-center gap-1.5">
                  <ListNumber index={index} ghost={index > 0} />
                  <span className="min-w-0 flex-1 truncate text-sm font-semibold text-bone">{member.name}</span>
                </span>
                <span className="mt-1 flex items-baseline gap-2">
                  <Points member={member} />
                  <span className="truncate text-2xs text-dim">{member.detachments.join(' + ')}</span>
                </span>
                {index === 0 ? (
                  <span className="mt-1 block text-2xs text-faint">Base · {member.unitCount} units</span>
                ) : (
                  <span className="mt-1 block text-2xs">
                    {pair && (pair.added || pair.removed || pair.loadouts) ? (
                      <span className="font-semibold text-info">
                        {[
                          pair.added ? `+${pair.added}` : null,
                          pair.removed ? `−${pair.removed}` : null,
                          pair.loadouts ? `${pair.loadouts} loadout` : null,
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </span>
                    ) : (
                      <span className="text-faint">Same units as the base</span>
                    )}
                    {onlyHere.slice(0, 2).map((row) => (
                      <span key={row.key} className="block truncate text-dim">
                        <span className="text-achieved">+</span> {row.name}
                      </span>
                    ))}
                    {dropped.slice(0, 2).map((row) => (
                      <span key={row.key} className="block truncate text-dim">
                        <span className="text-destructive">−</span> <span className="line-through">{row.name}</span>
                      </span>
                    ))}
                  </span>
                )}
              </ListLink>
            )
          })}
        </div>
      )}
    </>
  )
}

/** C: the base's row, the group as numbered links on one line, and where the lists differ folded beneath. */
function LibraryDiffC({ headId, headRow }: { headId: string; headRow: ReactNode }) {
  const { data, isPending } = useVariantGroup(headId)
  const [open, setOpen] = useState(false)
  if (isPending || !data)
    return (
      <>
        {headRow}
        <Skeleton className="mx-3 my-2 h-6" />
      </>
    )
  const differing = data.rows.filter((row) => !sameEverywhere(row)).length
  return (
    <>
      {headRow}
      <div className="flex flex-wrap items-center gap-1.5 py-1 pr-3 pl-12">
        <ArrowLeftRight className="size-3.5 text-faint" aria-hidden />
        {data.members.map((member, index) => (
          <ListLink
            key={member.id}
            id={member.id}
            className="inline-flex max-w-56 items-center gap-1.5 rounded-md border border-runner py-0.5 pr-2 pl-0.5 text-xs text-dim hover:bg-raised hover:text-bone"
          >
            <ListNumber index={index} ghost={index > 0} />
            <span className="min-w-0 truncate">{member.name}</span>
            <span className="readout text-faint">{member.points ?? '—'}</span>
          </ListLink>
        ))}
      </div>
      <Collapsible open={open} onOpenChange={setOpen}>
        <CollapsibleTrigger className="flex w-full items-center gap-1.5 py-1 pl-12 text-left text-xs text-dim hover:bg-raised hover:text-bone">
          <DisclosureChevron />
          Where they differ
          <span className="readout text-faint">{differing}</span>
        </CollapsibleTrigger>
        <CollapsibleContent className="pl-10">{open ? <DiffList id={headId} current={headId} compact /> : null}</CollapsibleContent>
      </Collapsible>
    </>
  )
}
