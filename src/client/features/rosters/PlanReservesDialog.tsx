import { useId, useMemo } from 'react'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Switch } from '@/components/ui/switch'
import type { SubmittedUnit } from '../../../core/battle'
import type { PlannedStart } from '../../../core/startingPlan'
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '../../components/Dialog'
import { Problem } from '../../components/Problem'
import { asSentence } from '../../text'
import { type StartRow, startRows } from './builder/startModel'

type Props = {
  units: readonly SubmittedUnit[]
  /** The number each unit's card goes by; its place in the list without one. */
  cardOf?: (at: number) => number
  /** Absent where the army data can't say what counts towards it, and nothing is then judged against it. */
  reserveLimit?: number
  /** Nothing can change while an edit is being priced, as the choices describe the list before it. */
  busy: boolean
  problem?: string | null
  /** A battle with this sealed list is under way. */
  inBattle?: boolean
  onStart: (row: StartRow, start: PlannedStart | null) => void
  /** Absent for a sealed list, whose revealed copy never shows its plan, and for a list nobody else can open. */
  shown?: { checked: boolean; onChange: (shown: boolean) => void }
  onClose: () => void
}

/** Where every unit of a list starts the battle, planned before it is declared at the table. */
export function PlanReservesDialog({ units, cardOf, reserveLimit, busy, problem, inBattle = false, onStart, shown, onClose }: Props) {
  const { rows, reservePoints } = useMemo(() => startRows(units, reserveLimit, cardOf), [cardOf, reserveLimit, units])
  const switchId = useId()
  const over = reserveLimit !== undefined && reservePoints > reserveLimit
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
          {inBattle ? <p className="mb-3 text-sm text-dim">Battles already started keep the plan they started with.</p> : null}
          <ul className="border-t border-edge">
            {rows.map((row) => (
              <StartSelect key={row.unitKey} row={row} busy={busy} onStart={onStart} />
            ))}
          </ul>
          {problem ? <Problem>{problem}</Problem> : null}
          {shown ? (
            <label htmlFor={switchId} className="mt-3 flex items-start gap-3">
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-semibold">Show to others</span>
                <span className="block text-xs text-dim">Anyone who can open this roster sees the plan, including opponents.</span>
              </span>
              <Switch id={switchId} aria-label="Show to others" checked={shown.checked} onCheckedChange={shown.onChange} />
            </label>
          ) : null}
        </DialogBody>
        <DialogFooter className="flex-row items-baseline justify-between text-sm sm:justify-between">
          <span className="text-dim">Reserve points</span>
          <span className={over ? 'readout text-discarded' : 'readout text-dim'} data-reserve-points>
            <b className={over ? 'text-discarded' : 'text-bone'}>{reservePoints}</b>
            {reserveLimit === undefined ? '' : ` / ${reserveLimit}`}
            {over ? ' · over the limit' : ''}
          </span>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function StartSelect({ row, busy, onStart }: { row: StartRow; busy: boolean; onStart: Props['onStart'] }) {
  const id = useId()
  return (
    <li className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 border-b border-edge py-2" data-start-unit={row.name}>
      <span className="min-w-0 flex-1 basis-40 text-sm font-semibold break-words">{row.name}</span>
      <Select
        items={row.choices.map(({ value, label }) => ({ value, label }))}
        value={row.value}
        disabled={busy}
        onValueChange={(next) => {
          const choice = row.choices.find(({ value }) => value === next)
          if (choice && choice.value !== row.value) onStart(row, choice.start)
        }}
      >
        <SelectTrigger aria-label={`Where ${row.name} starts`} className="w-full min-w-0 sm:w-52">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {row.choices.map(({ value, label, reason }, at) => (
            <SelectItem
              key={value}
              value={value}
              disabled={reason !== null && value !== row.value}
              aria-describedby={reason ? `${id}-${at}` : undefined}
            >
              <span className="min-w-0">
                <span className="block">{label}</span>
                {reason ? (
                  <span id={`${id}-${at}`} className="block text-2xs text-discarded">
                    {asSentence(reason)}
                  </span>
                ) : null}
              </span>
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </li>
  )
}
