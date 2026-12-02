import { useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { Table2 } from 'lucide-react'
import { type MouseEvent, type ReactNode, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { Skeleton } from '@/components/ui/skeleton'
import { cn } from '@/lib/utils'
import { capitalised } from '../../../core/text'
import {
  type CellDifference,
  type ComparisonRow,
  type LoadoutChange,
  cellDifference,
  rowDiffers,
  sameCell,
} from '../../../core/variantComparison'
import { DisclosureChevron } from '../../components/DisclosureChevron'
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '../../components/Dialog'
import type { rosterVariantComparisons } from '../../functions'
import { rosterVariantComparisonQuery } from '../../queries/rosters'
import { countLabel, formatList } from '../../text'
import { GROUPS } from '../../unitGroups'
import { useDispositionNames } from '../battle/setup/chrome'
import { ListNumber } from './ListNumber'

export type VariantComparisonData = NonNullable<Awaited<ReturnType<typeof rosterVariantComparisons>>[number]['comparison']>
type Member = VariantComparisonData['members'][number]

/** A cell that differs from the reference: Chart Blue is secondary information, and the words in it say how. */
const DIFFERS = 'bg-info/12 text-bone'

export const memberName = (member: { name: string }) => member.name || 'Unnamed roster'

/** The variant group of a roster the player owns, or null for a group with no list left; nothing is asked for until `enabled`. */
export const useVariantComparison = (id: string, enabled = true) =>
  useQuery({ ...rosterVariantComparisonQuery(id), enabled, select: (data) => (data?.members.length ? data : null) })

export function MemberPoints({ member, className }: { member: Member; className?: string }) {
  return (
    <span className={cn('readout text-xs text-dim', className)}>
      <span className="font-semibold text-bone">{member.points ?? '—'}</span>/{member.budget}
    </span>
  )
}

/** A link to another list in the group, held while an edit is unsaved, so leaving cannot drop it. */
export function MemberLink({
  id,
  hold = false,
  current = false,
  className,
  children,
}: {
  id: string
  hold?: boolean
  current?: boolean
  className?: string
  children: ReactNode
}) {
  return (
    <Link
      to="/rosters/$id"
      params={{ id }}
      aria-disabled={hold || undefined}
      aria-current={current ? 'page' : undefined}
      onClick={(event: MouseEvent) => {
        if (hold) event.preventDefault()
      }}
      className={className}
    >
      {children}
    </Link>
  )
}

export function ComparisonLoading() {
  return (
    <div className="space-y-2 p-3" aria-busy>
      <Skeleton className="h-5 w-2/3" />
      <Skeleton className="h-5 w-1/2" />
      <Skeleton className="h-5 w-3/4" />
    </div>
  )
}

export function ComparisonUnavailable() {
  return <p className="p-3 text-xs text-dim">These lists can be compared once you are back online.</p>
}

/** What changed in one unit's loadout, in a few words each; two units of one datasheet differ only in these parts. */
export function loadoutWords(change: LoadoutChange): string[] {
  return [
    change.models ? `${countLabel(change.models.to, 'model')} instead of ${change.models.from}` : null,
    ...change.gained.map((piece) => `+${piece.count} ${piece.name}`),
    ...change.lost.map((piece) => `−${piece.count} ${piece.name}`),
    change.warlord ? (change.warlord.to ? 'Warlord' : 'Not Warlord') : null,
    change.enhancement ? (change.enhancement.to ?? `No ${change.enhancement.from}`) : null,
    change.joins ? (change.joins.to ? `Leads ${change.joins.to}` : `No longer leads ${change.joins.from}`) : null,
    change.rides ? (change.rides.to ? `Starts in ${change.rides.to}` : `No longer starts in ${change.rides.from}`) : null,
  ].filter((word) => word !== null)
}

/** How many units of a datasheet one list has against the reference, saying which side has them. */
function countWords(difference: CellDifference, count: number, reference: string) {
  if (!difference.more && !difference.fewer) return null
  if (!count) return `${capitalised(reference)} has ${difference.fewer}`
  if (count === difference.more) return `Not in ${reference}`
  return difference.more ? `${difference.more} more than ${reference}` : `${difference.fewer} fewer than ${reference}`
}

/** A row across only the lists the current data builds in full; another list has no units to compare, so it is named instead. */
const comparedOnly = (data: VariantComparisonData) => (row: ComparisonRow) => ({
  ...row,
  cells: row.cells.filter((_, index) => data.members[index]!.compared),
})

/** Names the lists left out of the comparison, so a folded row never hides one the data could not read. */
function Uncompared({ data, className }: { data: VariantComparisonData; className?: string }) {
  const left = data.members.flatMap((member, index) => (member.compared ? [] : [String(index + 1)]))
  if (!left.length) return null
  return (
    <p className={cn('text-xs text-dim', className)}>
      {left.length === 1 ? `List ${left[0]} isn't` : `Lists ${formatList(left)} aren't`} compared, because the current army data can't build
      every unit in {left.length === 1 ? 'it' : 'them'}.
    </p>
  )
}

/** The setup facts a group can differ in, each compared by the ids behind it and shown by name. */
function useSetupFacts() {
  const dispositionName = useDispositionNames()
  return [
    {
      label: 'Detachment',
      key: (member: Member) => member.detachmentIds.join(' '),
      value: (member: Member) => member.detachments.join(' + ') || 'None',
    },
    {
      label: 'Disposition',
      key: (member: Member) => member.disposition ?? '',
      value: (member: Member) => (member.disposition ? (dispositionName(member.disposition)?.name ?? '—') : 'None'),
    },
    { label: 'Points', key: (member: Member) => String(member.budget), value: (member: Member) => String(member.budget) },
    {
      label: 'Format rules',
      key: (member: Member) => member.rules.join(' '),
      value: (member: Member) => (member.rules.length ? countLabel(member.rules.length, 'change') : 'Standard'),
    },
  ]
}

/** The setup facts and the datasheets some list in the group has differently from the others. */
export function useWhereTheyDiffer(data: VariantComparisonData) {
  const facts = useSetupFacts().filter((fact) => new Set(data.members.map(fact.key)).size > 1)
  const comparable = comparedOnly(data)
  return { facts, differing: data.rows.filter((row) => rowDiffers(comparable(row))) }
}

/**
 * Only where a variant group differs, against its base: the setup facts that differ, then each datasheet some list fields
 * differently, with every list's count on a numbered badge and what changed in a loadout named beneath it.
 */
export function VariantDifferences({ data, current }: { data: VariantComparisonData; current: string | null }) {
  const { facts, differing } = useWhereTheyDiffer(data)
  const same = data.rows.length - differing.length
  const base = data.members[0]!
  const everyList = data.members.every((member) => member.compared) ? 'every list' : 'every list compared'
  // A list is read against the base only when the data builds both.
  const againstBase = (index: number) => base.compared && data.members[index]!.compared
  return (
    <div className="space-y-2">
      <Uncompared data={data} />
      {facts.length || differing.length ? (
        <ul className="divide-y divide-edge">
          {facts.map((fact) => (
            <li key={fact.label} className="py-1.5">
              <span className="block text-xs text-dim">{fact.label}</span>
              <span className="mt-1 flex flex-wrap gap-1">
                {data.members.map((member, index) => (
                  <Badge key={member.id} index={index} current={member.id === current} differs={fact.key(member) !== fact.key(base)}>
                    {fact.value(member)}
                  </Badge>
                ))}
              </span>
            </li>
          ))}
          {differing.map((row) => (
            <li key={row.datasheet} className="py-1.5">
              <span className="block text-sm font-medium text-bone">{row.name}</span>
              <span className="mt-1 flex flex-wrap gap-1">
                {row.cells.map((cell, index) => (
                  <Badge
                    key={data.members[index]!.id}
                    index={index}
                    current={data.members[index]!.id === current}
                    differs={againstBase(index) && !sameCell(cellDifference(cell, row.cells[0]!))}
                  >
                    {data.members[index]!.compared ? (cell.length ? `×${cell.length}` : '—') : '?'}
                  </Badge>
                ))}
              </span>
              <ul className="mt-1 space-y-0.5 text-2xs text-dim">
                {row.cells.flatMap((cell, index) =>
                  index && againstBase(index)
                    ? cellDifference(cell, row.cells[0]!).loadouts.map((change, at) => (
                        <li key={`${index}:${at}`} className="flex items-baseline gap-1.5">
                          <ListNumber index={index} ghost />
                          <span>{loadoutWords(change).join(' · ')}</span>
                        </li>
                      ))
                    : [],
                )}
              </ul>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-xs text-dim">Every datasheet and setup is the same in {everyList}.</p>
      )}
      {same && (facts.length || differing.length) ? (
        <p className="text-xs text-dim">
          {countLabel(same, 'other datasheet')} {same === 1 ? 'is' : 'are'} the same in {everyList}.
        </p>
      ) : null}
    </div>
  )
}

function Badge({ index, current, differs, children }: { index: number; current: boolean; differs: boolean; children: ReactNode }) {
  return (
    <span
      className={cn(
        'inline-flex max-w-full items-center gap-1 rounded-md border border-runner py-px pr-1.5 pl-0.5 text-2xs text-dim',
        current && 'border-parchment',
        differs && 'border-info/70 bg-info/20 text-bone',
      )}
    >
      <ListNumber index={index} current={current} />
      <span className="readout min-w-0 truncate">{children}</span>
    </span>
  )
}

/** "Compare all": the whole group as one table, in a dialog its opener controls, which reads the group only while open. */
export function CompareAllDialog({
  id,
  current,
  hold,
  open,
  onOpenChange,
}: {
  id: string
  current: string | null
  hold?: boolean
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {open ? <VariantTableDialog id={id} current={current} hold={hold} /> : null}
    </Dialog>
  )
}

export function CompareAllButton({ onClick, className }: { onClick: () => void; className?: string }) {
  return (
    <Button variant="ghost" size="sm" onClick={onClick} className={cn('gap-1.5 text-info', className)}>
      <Table2 aria-hidden />
      Compare all
    </Button>
  )
}

function VariantTableDialog({ id, current, hold }: { id: string; current: string | null; hold?: boolean }) {
  const { data, isPending, isError } = useVariantComparison(id)
  return (
    <DialogContent size="lg" fill>
      <DialogHeader>
        <DialogTitle>Compare variants</DialogTitle>
        <DialogDescription className="text-sm text-dim">
          Every list in this group, a column each. A cell that differs from the list you compare with is marked.
        </DialogDescription>
      </DialogHeader>
      <DialogBody className="p-0">
        {data ? (
          <VariantTable data={data} current={current} hold={hold} />
        ) : isPending ? (
          <ComparisonLoading />
        ) : isError ? (
          <ComparisonUnavailable />
        ) : null}
      </DialogBody>
    </DialogContent>
  )
}

/** A row per datasheet and a column per list, each cell marked where it differs from the reference list, the base until another is chosen. */
function VariantTable({ data, current, hold }: { data: VariantComparisonData; current: string | null; hold?: boolean }) {
  // Kept by id, so a list leaving the group while the table is open never shifts the reference onto another.
  const [referenceId, setReferenceId] = useState(data.members[0]!.id)
  const at = Math.max(
    0,
    data.members.findIndex((member) => member.id === referenceId),
  )
  const [everything, setEverything] = useState(false)
  const facts = useSetupFacts()
  const comparable = comparedOnly(data)
  const rows = everything ? data.rows : data.rows.filter((row) => rowDiffers(comparable(row)))
  const hidden = data.rows.length - rows.length
  const reference = at ? `list ${at + 1}` : 'the base'
  const compared = (index: number) => data.members[index]!.compared
  const sticky = 'sticky left-0 z-10 bg-panel'
  return (
    <div className="flex min-h-0 flex-col">
      <div className="space-y-1 border-b border-edge px-4 py-2">
        <p className="text-xs text-dim">
          Compared with <span className="font-semibold text-bone">{memberName(data.members[at]!)}</span>. Choose a list's number to compare
          with it instead.
        </p>
        <Uncompared data={data} />
      </div>
      <div className="min-h-0 overflow-auto">
        <table className="w-max min-w-full border-separate border-spacing-0 text-sm">
          <thead>
            <tr>
              <th
                className={cn(
                  sticky,
                  'top-0 z-20 min-w-28 border-b border-edge px-3 py-2 text-left align-bottom text-xs font-normal text-dim',
                )}
              >
                Datasheet
              </th>
              {data.members.map((member, index) => (
                <th
                  key={member.id}
                  className={cn(
                    'sticky top-0 min-w-36 border-b border-edge bg-panel px-3 py-2 text-left align-bottom font-normal',
                    member.id === current && 'shadow-[inset_0_3px_0_var(--color-parchment)]',
                  )}
                >
                  <span className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setReferenceId(member.id)}
                      aria-pressed={index === at}
                      aria-label={`Compare with ${memberName(member)}`}
                      className="rounded-full"
                    >
                      <ListNumber index={index} ghost={index !== at} />
                    </button>
                    {index === 0 ? <span className="text-2xs text-faint">Base</span> : null}
                    {member.id === current ? <span className="text-2xs text-parchment">Open</span> : null}
                  </span>
                  <MemberLink id={member.id} hold={hold} className="mt-1 block max-w-44 truncate font-semibold text-bone hover:underline">
                    {memberName(member)}
                  </MemberLink>
                  <MemberPoints member={member} className="mt-0.5 block" />
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {facts.map((fact) => (
              <tr key={fact.label}>
                <th scope="row" className={cn(sticky, 'border-b border-edge px-3 py-1.5 text-left text-xs font-normal text-dim')}>
                  {fact.label}
                </th>
                {data.members.map((member, index) => (
                  <td
                    key={member.id}
                    className={cn(
                      'max-w-44 border-b border-edge px-3 py-1.5 text-xs',
                      index !== at && fact.key(member) !== fact.key(data.members[at]!) && DIFFERS,
                    )}
                  >
                    {fact.value(member)}
                  </td>
                ))}
              </tr>
            ))}
            {GROUPS.map(({ id, plural }) => {
              const shelf = rows.filter((row) => row.group === id)
              return shelf.length ? (
                <ShelfRows key={id} plural={plural} rows={shelf} at={at} reference={reference} compared={compared} sticky={sticky} />
              ) : null
            })}
          </tbody>
        </table>
        {hidden ? (
          <p className="px-4 py-3 text-xs text-dim">
            {countLabel(hidden, 'datasheet')} {hidden === 1 ? 'is' : 'are'} the same in every list.{' '}
            <button type="button" className="quiet-link text-info" onClick={() => setEverything(true)}>
              Show {hidden === 1 ? 'it' : 'them'}
            </button>
          </p>
        ) : null}
      </div>
    </div>
  )
}

function ShelfRows({
  plural,
  rows,
  at,
  reference,
  compared,
  sticky,
}: {
  plural: string
  rows: ComparisonRow[]
  at: number
  reference: string
  compared: (index: number) => boolean
  sticky: string
}) {
  return (
    <>
      <tr>
        <th scope="rowgroup" className={cn(sticky, 'px-3 pt-4 pb-1 text-left text-sm font-semibold text-bone')}>
          {plural}
        </th>
        <td colSpan={rows[0]!.cells.length} />
      </tr>
      {rows.map((row) => (
        <tr key={row.datasheet}>
          <th
            scope="row"
            className={cn(sticky, 'max-w-32 border-b border-edge px-3 py-1.5 text-left align-top font-medium text-bone sm:max-w-48')}
          >
            {row.name}
          </th>
          {row.cells.map((cell, index) => {
            const difference = index !== at && compared(index) && compared(at) ? cellDifference(cell, row.cells[at]!) : null
            const count = difference && countWords(difference, cell.length, reference)
            return (
              <td
                key={index}
                className={cn('max-w-52 border-b border-edge px-3 py-1.5 align-top', difference && !sameCell(difference) && DIFFERS)}
              >
                {!compared(index) ? (
                  <span className="text-faint">?</span>
                ) : cell.length ? (
                  <span className="flex items-baseline gap-1.5">
                    <span className="figure text-base">×{cell.length}</span>
                    <span className="text-xs text-dim">{cell.map((unit) => unit.models).join(' + ')}</span>
                    <span className="readout ml-auto text-xs text-faint">{cell.reduce((sum, unit) => sum + unit.points, 0)}</span>
                  </span>
                ) : (
                  <span className="text-faint">—</span>
                )}
                {count ? <span className="block text-2xs font-semibold text-info">{count}</span> : null}
                {difference?.loadouts.map((change, changeAt) => (
                  <span key={changeAt} className="block text-2xs text-dim">
                    {loadoutWords(change).join(' · ')}
                  </span>
                ))}
              </td>
            )
          })}
        </tr>
      ))}
    </>
  )
}

/**
 * The foot of a variant group's card in the library: where its lists differ from the base, folded, and the whole group as
 * a table. Its count arrives with the other rows the library reads.
 */
export function VariantGroupFold({ id }: { id: string }) {
  const { data, isPending, isError } = useVariantComparison(id)
  const [comparing, setComparing] = useState(false)
  return (
    <Collapsible className="pl-4 sm:pl-12">
      <div className="flex items-center gap-2 pr-1">
        <CollapsibleTrigger className="flex min-w-0 flex-1 items-center gap-1.5 py-1.5 text-left text-xs text-dim hover:text-bone">
          <DisclosureChevron />
          Where they differ from the base
          {data ? <DifferenceCount data={data} /> : isPending ? <Skeleton className="h-3 w-4" /> : null}
        </CollapsibleTrigger>
        <CompareAllButton onClick={() => setComparing(true)} />
      </div>
      <CollapsibleContent className="pr-3 pb-3">
        {data ? (
          <VariantDifferences data={data} current={null} />
        ) : isPending ? (
          <ComparisonLoading />
        ) : isError ? (
          <ComparisonUnavailable />
        ) : null}
      </CollapsibleContent>
      <CompareAllDialog id={id} current={null} open={comparing} onOpenChange={setComparing} />
    </Collapsible>
  )
}

function DifferenceCount({ data }: { data: VariantComparisonData }) {
  const { facts, differing } = useWhereTheyDiffer(data)
  return <span className="readout text-faint">{facts.length + differing.length}</span>
}
