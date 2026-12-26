import { ArrowDownToLine, ChevronDown, Clock, MapPin, TriangleAlert, Truck } from 'lucide-react'
import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuRadioGroup, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Switch } from '@/components/ui/switch'
import type { SubmittedUnit, UnitFormation } from '../../../core/battle'
import type { PlannedStart } from '../../../core/startingPlan'
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '../../components/Dialog'
import { FillBar } from '../../components/FillBar'
import { DropdownMenuRadioItem } from '../../components/Menu'
import { SectionHeading } from '../../components/SectionHeading'
import { asSentence } from '../../text'
import { PointsChip } from './builder/PointsChip'
import { type StartGroup, type StartRow, startRows } from './builder/startModel'
import { ModelCount } from './builder/UnitCard'

type Props = {
  units: readonly SubmittedUnit[]
  /** The number each unit's card goes by; its place in the list without one. */
  cardOf?: (at: number) => number
  /** Absent where the army data can't say what counts towards it, and nothing is then judged against it. */
  reserveLimit?: number
  /** Nothing can change while an edit is being priced, as the choices describe the list before it. */
  busy: boolean
  /** A battle with this sealed list is under way. */
  inBattle?: boolean
  onStart: (row: StartRow, start: PlannedStart | null) => void
  /** Absent for a sealed list, whose revealed copy never shows its plan, and for a list nobody else can open. */
  shown?: { checked: boolean; onChange: (shown: boolean) => void }
  onClose: () => void
}

type Choice = StartRow['choices'][number]

const ICONS: Record<UnitFormation, typeof Truck> = {
  embarked: Truck,
  'deep-strike': ArrowDownToLine,
  'strategic-reserves': Clock,
  battlefield: MapPin,
}

/** Where every unit of a list starts the battle, planned before it is declared at the table. */
export function PlanReservesDialog({ units, cardOf, reserveLimit, busy, inBattle = false, onStart, shown, onClose }: Props) {
  const { rows, groups, reservePoints } = useMemo(() => startRows(units, reserveLimit, cardOf), [cardOf, reserveLimit, units])
  const switchId = useId()
  const { list, moved, follow } = useMovedRow(rows, busy)
  return (
    <Dialog open onOpenChange={(open) => (open ? null : onClose())}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Plan reserves</DialogTitle>
          <DialogDescription>
            {shown
              ? 'Choose units to start embarked or in reserves. The rest start on the battlefield.'
              : 'Choose units to start embarked or in reserves. The rest start on the battlefield. Opponents never see this plan.'}
          </DialogDescription>
        </DialogHeader>
        <DialogBody>
          {inBattle ? <p className="text-sm text-dim">Battles already started keep the plan they started with.</p> : null}
          <div ref={list} className="ph-no-capture space-y-3">
            {groups.map((group) => (
              <StartSection
                key={group.value}
                group={group}
                busy={busy}
                onMove={(row, choice) => {
                  follow(row, choice)
                  onStart(row, choice.start)
                }}
              />
            ))}
            <output className="sr-only">{moved}</output>
          </div>
          {shown ? (
            <label htmlFor={switchId} className="flex items-start gap-3">
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-semibold">Show to others</span>
                <span className="block text-xs text-dim">Anyone who can open this roster sees the plan, including opponents.</span>
              </span>
              <Switch id={switchId} aria-label="Show to others" checked={shown.checked} onCheckedChange={shown.onChange} />
            </label>
          ) : null}
        </DialogBody>
        <ReservePoints points={reservePoints} limit={reserveLimit} />
      </DialogContent>
    </Dialog>
  )
}

/**
 * A moved row is drawn anew under its next heading, and a sealed list's only once its save is answered, so the keyboard's place and the
 * scroll follow it there, and `moved` says where it went.
 */
function useMovedRow(rows: readonly StartRow[], busy: boolean) {
  const list = useRef<HTMLDivElement>(null)
  const following = useRef<{ unitKey: string; choice: Choice }>(null)
  const [moved, setMoved] = useState('')
  useEffect(() => {
    if (busy || !following.current) return
    const { unitKey, choice } = following.current
    following.current = null
    const row = rows.find((candidate) => candidate.unitKey === unitKey)
    if (row?.value === choice.value) setMoved(`${row.name}: ${choice.label}`)
    const item = [...(list.current?.querySelectorAll<HTMLElement>('[data-start-key]') ?? [])].find(
      (candidate) => candidate.dataset.startKey === unitKey,
    )
    item?.scrollIntoView({ block: 'nearest' })
    // Whatever the player has reached for since keeps the focus; only what lost it with the old row gives it back.
    if ((document.activeElement as HTMLElement | null)?.closest('button, [role="switch"]')) return
    item?.querySelector<HTMLElement>('[data-start-move]')?.focus({ preventScroll: true })
  }, [busy, rows])
  return {
    list,
    moved,
    follow: (row: StartRow, choice: Choice) => {
      following.current = { unitKey: row.unitKey, choice }
    },
  }
}

type OnMove = (row: StartRow, choice: Choice) => void

function StartSection({ group, busy, onMove }: { group: StartGroup; busy: boolean; onMove: OnMove }) {
  const { formation, label, load, points, rows } = group
  const Icon = ICONS[formation]
  const reserved = formation === 'deep-strike' || formation === 'strategic-reserves'
  return (
    <section aria-label={label} data-start-group={formation}>
      <SectionHeading
        icon={<Icon className="size-4 shrink-0 text-dim" aria-hidden />}
        title={label}
        count={rows.length}
        className="phone-bleed mb-0 gap-y-0 border-b border-parchment/60 bleed-px-0 pb-1 wrap-anywhere"
        action={
          reserved ? (
            <span className="readout text-sm text-dim">{points} pts</span>
          ) : load ? (
            <span className="readout flex items-center gap-2 text-sm text-dim">
              {load.label}
              <FillBar value={load.used} of={load.capacity} className="h-1 w-16 shrink-0 rounded-full" />
            </span>
          ) : undefined
        }
      />
      <ul className="phone-bleed divide-y divide-edge border-b border-edge">
        {rows.map((row) => (
          <StartItem key={row.unitKey} row={row} busy={busy} onMove={onMove} />
        ))}
      </ul>
    </section>
  )
}

function StartItem({ row, busy, onMove }: { row: StartRow; busy: boolean; onMove: OnMove }) {
  return (
    <li // A group's first row comes into view with its heading.
      className="flex flex-wrap items-center gap-x-3 gap-y-1 bleed-px-0 py-2 first:scroll-mt-14"
      data-start-unit={row.name}
      data-start-key={row.unitKey}
    >
      <span className="min-w-0 flex-1 basis-40 wrap-anywhere">
        <span className="block text-[1.0625rem] leading-snug font-semibold text-bone">
          {row.unit}
          <ModelCount models={row.models} />
        </span>
        {row.joined ? <span className="block text-xs text-dim">{row.joined}</span> : null}
      </span>
      <span className="ml-auto flex shrink-0 items-center gap-3">
        <PointsChip points={row.points} />
        <MoveMenu row={row} busy={busy} onMove={onMove} />
      </span>
    </li>
  )
}

function MoveMenu({ row, busy, onMove }: { row: StartRow; busy: boolean; onMove: OnMove }) {
  const id = useId()
  return (
    <DropdownMenu>
      <DropdownMenuTrigger disabled={busy} render={<Button variant="outline" size="sm" data-start-move aria-label={`Move ${row.name}`} />}>
        Move
        <ChevronDown data-icon="inline-end" aria-hidden />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="ph-no-capture w-72">
        <DropdownMenuRadioGroup
          value={row.value}
          onValueChange={(next) => {
            const choice = row.choices.find(({ value }) => value === next)
            if (choice && choice.value !== row.value) onMove(row, choice)
          }}
        >
          {row.choices.map(({ value, label, reason }, at) => (
            <DropdownMenuRadioItem
              key={value}
              value={value}
              closeOnClick
              aria-label={label}
              aria-describedby={reason ? `${id}-${at}` : undefined}
              disabled={busy || (reason !== null && value !== row.value)}
              className="items-start data-disabled:opacity-100"
            >
              <span className="min-w-0 flex-1 wrap-anywhere">
                <span className={reason !== null && value !== row.value ? 'block text-faint' : 'block'}>{label}</span>
                {reason ? (
                  <span id={`${id}-${at}`} className="mt-0.5 block text-2xs text-discarded">
                    {asSentence(reason)}
                  </span>
                ) : null}
              </span>
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/** Set as the roster's own footer sets its points. */
function ReservePoints({ points, limit }: { points: number; limit?: number }) {
  const over = limit !== undefined && points > limit
  return (
    <DialogFooter className="relative flex-row flex-wrap items-baseline justify-start gap-x-3 gap-y-1 sm:justify-start" data-reserve-points>
      {limit === undefined ? null : (
        <FillBar value={points} of={limit} tone={over ? 'bg-discarded' : undefined} className="absolute inset-x-0 -top-px h-1.5" />
      )}
      <span className={`figure text-2xl leading-none whitespace-nowrap ${over ? 'text-discarded' : 'text-bone'}`}>
        <span key={points} className="inline-block animate-figure">
          {points}
        </span>
        {limit === undefined ? null : <span className="text-base text-faint">/{limit}</span>}
      </span>
      <span className="text-sm text-dim">Reserve points</span>
      {limit === undefined ? null : (
        <span className={`readout ml-auto flex items-center gap-1 text-sm ${over ? 'text-discarded' : 'text-dim'}`}>
          {over ? <TriangleAlert className="size-3.5 shrink-0" aria-hidden /> : null}
          {over ? `${points - limit} over the limit` : `${limit - points} left`}
        </span>
      )}
    </DialogFooter>
  )
}
