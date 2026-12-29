import { Choice } from './Choice'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from './Select'

const MINUTES = [60, 75, 90, 105, 120]

export const clockLimitLabel = (minutes: number) => `${minutes} min each side`

/** `none` means no clock at a table and a free choice in an event. */
export function ClockLimitChoice({
  value,
  none,
  disabled,
  onChange,
}: {
  value: number | null
  none: { name: string; detail: string }
  disabled: boolean
  onChange: (minutes: number | null) => void
}) {
  return (
    <Choice
      label="Chess clock"
      value={String(value ?? 0)}
      options={[{ value: '0', ...none }, ...MINUTES.map((each) => ({ value: String(each), name: `${each} min`, detail: 'Each side' }))]}
      columns={3}
      disabled={disabled}
      onChange={(minutes) => onChange(Number(minutes) || null)}
    />
  )
}

/** The same limits as one line of a form, where each table may choose its own. */
export function ClockLimitSelect({
  id,
  value,
  disabled,
  onChange,
}: {
  id: string
  value: number | null
  disabled: boolean
  onChange: (minutes: number | null) => void
}) {
  const label = (minutes: number) => (minutes ? clockLimitLabel(minutes) : 'Players choose')
  return (
    <Select value={String(value ?? 0)} disabled={disabled} onValueChange={(minutes) => onChange(Number(minutes) || null)}>
      <SelectTrigger id={id} className="h-10">
        <SelectValue>{() => label(value ?? 0)}</SelectValue>
      </SelectTrigger>
      <SelectContent>
        {[0, ...MINUTES].map((minutes) => (
          <SelectItem key={minutes} value={String(minutes)}>
            {label(minutes)}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}
