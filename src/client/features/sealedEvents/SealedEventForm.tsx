import { Input } from '@/components/ui/input'
import { sealedEventArmyPointsError, sealedEventFormat, type SealedEventAllowance } from '../../../core/sealedEvent'
import { pointsBudgetError } from '../../../core/battleFormat'
import type { TableShape } from '../../../core/tableShape'
import { ClockLimitField } from '../../components/ClockLimitChoice'
import { FieldRow, FieldRows } from '../../components/FieldRow'
import { inputMoment, momentFromInput } from '../../dates'
import { SealedEventRuleFields, ROSTER_RULE } from './SealedEventRuleFields'
import { sealedEventAllowances } from './sealedEvent'

export type SealedEventFormValue = {
  format: TableShape
  rosterLimit: number
  allowances: SealedEventAllowance[]
  pointsBudget: number | null
  soloPoints: number | null
  allyPoints: number | null
  sharedPoints: boolean
  playsAt: number | null
  sealBy: number | null
  clockLimitMinutes: number | null
}

export function SealedEventFormFields({
  idPrefix,
  value,
  ruleLock,
  shapeLock,
  disabled,
  onChange,
}: {
  idPrefix: string
  value: SealedEventFormValue
  /** Why the format and points can no longer change, or null while they can. */
  ruleLock: string | null
  /** Why the format and size can no longer change while points and house rules still can, or null. */
  shapeLock: string | null
  disabled: boolean
  onChange: (value: SealedEventFormValue) => void
}) {
  const rows = <ScheduleRows idPrefix={idPrefix} value={value} disabled={disabled} onChange={onChange} />
  if (ruleLock)
    return (
      <>
        <div className="space-y-1.5">
          <p className="eyebrow">Format and points</p>
          <p className="font-semibold">{sealedEventFormat(value)}</p>
          <p className="text-sm text-dim">House rules: {sealedEventAllowances(value)}</p>
          <p className="text-xs text-dim">{[ROSTER_RULE[value.format], ruleLock].filter(Boolean).join(' ')}</p>
        </div>
        <FieldRows>{rows}</FieldRows>
      </>
    )
  return (
    <SealedEventRuleFields value={value} shapeLock={shapeLock} disabled={disabled} onChange={(rule) => onChange({ ...value, ...rule })}>
      {rows}
    </SealedEventRuleFields>
  )
}

export const sealedEventFormValid = (value: SealedEventFormValue) =>
  !pointsBudgetError(value.rosterLimit, value.pointsBudget) && !sealedEventArmyPointsError(value.format, value) && !scheduleProblem(value)

const scheduleProblem = ({ playsAt, sealBy }: Pick<SealedEventFormValue, 'playsAt' | 'sealBy'>) =>
  playsAt !== null && sealBy !== null && sealBy > playsAt ? 'Set the roster deadline before the date it’s played.' : null

function ScheduleRows({
  idPrefix,
  value,
  disabled,
  onChange,
}: {
  idPrefix: string
  value: SealedEventFormValue
  disabled: boolean
  onChange: (value: SealedEventFormValue) => void
}) {
  const problem = scheduleProblem(value)
  const moment = (key: 'playsAt' | 'sealBy', id: string) => (
    <Input
      id={id}
      type="datetime-local"
      className="h-10 w-auto min-w-44 shrink-0"
      value={inputMoment(value[key])}
      aria-invalid={key === 'sealBy' && problem ? true : undefined}
      disabled={disabled}
      onChange={(event) => onChange({ ...value, [key]: momentFromInput(event.target.value) })}
    />
  )
  return (
    <>
      <FieldRow label="Played on" htmlFor={`${idPrefix}-plays-at`} help="Optional">
        {moment('playsAt', `${idPrefix}-plays-at`)}
      </FieldRow>
      <FieldRow
        label="Lists due"
        htmlFor={`${idPrefix}-seal-by`}
        help={problem ? <span className="text-destructive">{problem}</span> : value.sealBy ? 'Nobody can seal after this.' : 'Optional'}
      >
        {moment('sealBy', `${idPrefix}-seal-by`)}
      </FieldRow>
      <FieldRow label="Chess clock" htmlFor={`${idPrefix}-clock`}>
        <ClockLimitField
          id={`${idPrefix}-clock`}
          value={value.clockLimitMinutes}
          disabled={disabled}
          onChange={(clockLimitMinutes) => onChange({ ...value, clockLimitMinutes })}
        />
      </FieldRow>
    </>
  )
}
