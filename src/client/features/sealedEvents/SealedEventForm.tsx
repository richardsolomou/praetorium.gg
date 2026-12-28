import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { sealedEventArmyPointsError, sealedEventFormat, type SealedEventAllowance } from '../../../core/sealedEvent'
import { pointsBudgetError } from '../../../core/battle'
import type { TableShape } from '../../../core/tableShape'
import { ClockLimitChoice } from '../../components/ClockLimitChoice'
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
  return (
    <>
      <div className="space-y-4">
        {ruleLock ? (
          <div className="space-y-1.5">
            <p className="eyebrow">Format and points</p>
            <p className="font-semibold">{sealedEventFormat(value)}</p>
            <p className="text-sm text-dim">House rules: {sealedEventAllowances(value)}</p>
            <p className="text-xs text-dim">{[ROSTER_RULE[value.format], ruleLock].filter(Boolean).join(' ')}</p>
          </div>
        ) : (
          <SealedEventRuleFields
            value={value}
            shapeLock={shapeLock}
            disabled={disabled}
            onChange={(rule) => onChange({ ...value, ...rule })}
          />
        )}
      </div>
      <ScheduleFields idPrefix={idPrefix} value={value} disabled={disabled} onChange={onChange} />
      <ClockLimitChoice
        value={value.clockLimitMinutes}
        none={{ name: 'Players choose', detail: 'Each table sets its own' }}
        disabled={disabled}
        onChange={(clockLimitMinutes) => onChange({ ...value, clockLimitMinutes })}
      />
    </>
  )
}

export const sealedEventFormValid = (value: SealedEventFormValue) =>
  !pointsBudgetError(value.rosterLimit, value.pointsBudget) && !sealedEventArmyPointsError(value.format, value) && !scheduleProblem(value)

const scheduleProblem = ({ playsAt, sealBy }: Pick<SealedEventFormValue, 'playsAt' | 'sealBy'>) =>
  playsAt !== null && sealBy !== null && sealBy > playsAt ? 'Set the roster deadline before the date it’s played.' : null

function ScheduleFields({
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
  return (
    <div className="space-y-1.5">
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor={`${idPrefix}-plays-at`}>Played on</Label>
          <Input
            id={`${idPrefix}-plays-at`}
            type="datetime-local"
            value={inputMoment(value.playsAt)}
            disabled={disabled}
            onChange={(event) => onChange({ ...value, playsAt: momentFromInput(event.target.value) })}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor={`${idPrefix}-seal-by`}>Lists due</Label>
          <Input
            id={`${idPrefix}-seal-by`}
            type="datetime-local"
            value={inputMoment(value.sealBy)}
            aria-invalid={problem ? true : undefined}
            disabled={disabled}
            onChange={(event) => onChange({ ...value, sealBy: momentFromInput(event.target.value) })}
          />
        </div>
      </div>
      <p className={`text-xs ${problem ? 'text-destructive' : 'text-dim'}`}>
        {problem ?? 'Both optional. After the deadline nobody can seal, and anyone who hasn’t sealed doesn’t play.'}
      </p>
    </div>
  )
}
