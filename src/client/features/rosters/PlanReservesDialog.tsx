import { ArrowDownToLine, ChevronDown, Clock, MapPin, TriangleAlert } from 'lucide-react'
import { type ReactNode, useEffect, useId, useMemo, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Switch } from '@/components/ui/switch'
import { cn } from '@/lib/utils'
import type { SubmittedUnit } from '../../../core/battle'
import type { PlannedStart } from '../../../core/startingPlan'
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '../../components/Dialog'
import { FillBar } from '../../components/FillBar'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from '../../components/Menu'
import { SectionHeading } from '../../components/SectionHeading'
import { asSentence } from '../../text'
import { PointsChip } from './builder/PointsChip'
import {
  type EmbarkCard,
  type EmbarkChoice,
  embarkOffers,
  NO_EMBARK,
  type StartEntry,
  type StartGroup,
  type StartRow,
  startRows,
} from './builder/startModel'
import { BoardAction, CarryAction, ModelCount } from './builder/UnitCard'

export type ReservesPlanProps = {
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
}

type Choice = StartRow['choices'][number]

const ICONS: Record<StartGroup['formation'], typeof Clock> = {
  'deep-strike': ArrowDownToLine,
  'strategic-reserves': Clock,
  battlefield: MapPin,
}

export const RESERVES_PLAN = { title: 'Plan reserves', description: 'Pick what starts in reserves or a transport.' }

/** The reserves plan on its own, for a sealed list, which has no deployment to plan beside it. */
export function PlanReservesDialog({ onClose, ...plan }: ReservesPlanProps & { onClose: () => void }) {
  return (
    <Dialog open onOpenChange={(open) => (open ? null : onClose())}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{RESERVES_PLAN.title}</DialogTitle>
          <DialogDescription>{RESERVES_PLAN.description}</DialogDescription>
        </DialogHeader>
        <ReservesPlan {...plan} />
      </DialogContent>
    </Dialog>
  )
}

/** Where every unit of a list starts the battle, planned before it is declared at the table: a dialog's body and footer. */
export function ReservesPlan({ units, cardOf, reserveLimit, busy, inBattle = false, onStart, shown }: ReservesPlanProps) {
  const { rows, groups, reservePoints, offers } = useMemo(() => {
    const plan = startRows(units, reserveLimit, cardOf)
    return { ...plan, offers: embarkOffers(plan) }
  }, [cardOf, reserveLimit, units])
  const switchId = useId()
  const { list, moved, follow } = useMovedRow(rows, busy)
  const onMove: OnMove = (row, choice) => {
    follow(row, choice)
    onStart(row, choice.start)
  }
  const onEmbark = ({ passenger, transport }: EmbarkChoice) => {
    const row = rows.find(({ card }) => card === passenger)
    const choice = row?.choices.find(({ ride }) => ride?.transport === transport)
    if (row && choice) onMove(row, choice)
  }
  const held = groups.filter(({ formation }) => formation !== 'battlefield')
  const section = (group: StartGroup) => (
    <StartSection key={group.formation} group={group} offers={offers} busy={busy} onMove={onMove} onEmbark={onEmbark} />
  )
  return (
    <>
      <DialogBody>
        {/* Beside the board the dialog is as wide as the board needs: what is held back then stands beside the battlefield. */}
        <div className="@container w-full space-y-4">
          {shown ? (
            <label htmlFor={switchId} className="flex items-start gap-3">
              <Switch
                id={switchId}
                aria-label="Show to others"
                checked={shown.checked}
                onCheckedChange={shown.onChange}
                className="mt-0.5"
              />
              <span className="min-w-0">
                <span className="block text-sm font-semibold">Show to others</span>
                <span className="block text-xs text-dim">Anyone who can open this roster sees the plan, including opponents.</span>
              </span>
            </label>
          ) : null}
          <p className="text-sm text-dim">
            {shown
              ? 'Passengers start where their transport does.'
              : 'Passengers start where their transport does. Opponents never see this plan.'}
          </p>
          {inBattle ? <p className="text-sm text-dim">Battles already started keep the plan they started with.</p> : null}
          <div ref={list} className="ph-no-capture grid grid-cols-[minmax(0,1fr)] items-start gap-3 @3xl:grid-cols-2 @3xl:gap-x-8">
            <div className={cn('@3xl:sticky @3xl:top-0', held.length ? 'space-y-3' : 'hidden @3xl:block')}>
              {held.map(section)}
              {held.length ? null : (
                <>
                  <SectionHeading
                    icon={<Clock className="size-4 shrink-0 text-dim" aria-hidden />}
                    title="Reserves"
                    count={0}
                    className="mb-0 border-b border-parchment/60 pb-1"
                  />
                  <p className="py-3 text-sm text-dim">No units in reserves.</p>
                </>
              )}
            </div>
            <div>{groups.filter(({ formation }) => formation === 'battlefield').map(section)}</div>
            <output className="sr-only">{moved}</output>
          </div>
        </div>
      </DialogBody>
      <ReservePoints points={reservePoints} limit={reserveLimit} />
    </>
  )
}

/**
 * A moved row is drawn anew under its next heading or transport, and a sealed list's only once its save is answered, so the keyboard's place and the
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

type Moves = { offers: ReadonlyMap<number, EmbarkCard>; busy: boolean; onMove: OnMove; onEmbark: (choice: EmbarkChoice) => void }

/** One width for every row's button, so the buttons and the points beside them line up down the whole list. */
const ACTION = 'w-18'

function StartSection({ group, ...moves }: { group: StartGroup } & Moves) {
  const { formation, label, points, count, entries } = group
  const Icon = ICONS[formation]
  return (
    <section aria-label={label} data-start-group={formation}>
      <SectionHeading
        icon={<Icon className="size-4 shrink-0 text-dim" aria-hidden />}
        title={label}
        count={count}
        className="phone-bleed mb-0 gap-y-0 border-b border-parchment/60 bleed-px-0 pb-1 wrap-anywhere"
        action={formation === 'battlefield' ? undefined : <span className="readout text-sm text-dim">{points} pts</span>}
      />
      <ul className="phone-bleed divide-y divide-edge border-b border-edge">
        {entries.map((entry) => (
          <StartItem key={entry.row.unitKey} entry={entry} {...moves} />
        ))}
      </ul>
    </section>
  )
}

function StartItem({ entry: { row, load, aboard }, offers, busy, onMove, onEmbark }: { entry: StartEntry } & Moves) {
  const { canBoard, canCarry } = offers.get(row.card) ?? NO_EMBARK
  return (
    <li // A group's first row comes into view with its heading.
      className="bleed-px-0 py-2 first:scroll-mt-14"
      data-start-unit={row.name}
      data-start-key={row.unitKey}
    >
      <UnitLine row={row}>
        <MoveMenu row={row} busy={busy} onMove={onMove} />
      </UnitLine>
      {aboard.length ? (
        <fieldset aria-label={`Embarked in ${row.name}`} className="my-1 min-w-0 border-l-2 border-edge pl-3">
          <ul className="divide-y divide-edge">
            {aboard.map((passenger) => (
              <li key={passenger.unitKey} className="py-1.5" data-start-unit={passenger.name} data-start-key={passenger.unitKey}>
                <UnitLine row={passenger}>
                  <Button
                    variant="outline"
                    size="sm"
                    className={ACTION}
                    data-start-move
                    disabled={busy}
                    aria-label={`Remove ${passenger.name} from ${row.name}`}
                    onClick={() => onMove(passenger, passenger.choices[0]!)}
                  >
                    Remove
                  </Button>
                </UnitLine>
              </li>
            ))}
          </ul>
          {load ? (
            <span className="readout flex items-center justify-end gap-2 pb-1 text-sm text-dim">
              {load.label}
              <FillBar value={load.used} of={load.capacity} className="h-1 w-16 shrink-0 rounded-full" />
            </span>
          ) : null}
        </fieldset>
      ) : null}
      <div className="flex flex-wrap empty:hidden">
        <BoardAction unit={row.name} choices={canBoard} busy={busy} onEmbark={onEmbark} />
        <CarryAction unit={row.name} choices={canCarry} busy={busy} onEmbark={onEmbark} />
      </div>
    </li>
  )
}

function UnitLine({ row, children }: { row: StartRow; children: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
      <UnitName row={row} />
      <span className="ml-auto flex shrink-0 items-center gap-3">
        <PointsChip points={row.points} />
        {children}
      </span>
    </div>
  )
}

function UnitName({ row }: { row: StartRow }) {
  return (
    <span className="min-w-0 flex-1 basis-32 wrap-anywhere">
      <span className="block text-[1.0625rem] leading-snug font-semibold text-bone">
        {row.unit}
        <ModelCount models={row.models} />
      </span>
      {row.joined ? <span className="block text-xs text-dim">{row.joined}</span> : null}
      {row.problem ? <span className="block text-xs text-discarded">{asSentence(row.problem)}</span> : null}
    </span>
  )
}

function MoveMenu({ row, busy, onMove }: { row: StartRow; busy: boolean; onMove: OnMove }) {
  const id = useId()
  // Embarking has its own control: a passenger's place is its transport's.
  const places = row.choices.filter(({ start }) => start?.formation !== 'embarked')
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        disabled={busy}
        render={<Button variant="outline" size="sm" className={ACTION} data-start-move aria-label={`Move ${row.name}`} />}
      >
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
          {places.map(({ value, label, reason }, at) => (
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
