import { useState } from 'react'
import { PickRows, SETUP_FIELD, SetupPicker } from './SetupPicker'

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
  none: { name: string; facts: string }
  disabled?: boolean
  onChange: (minutes: number | null) => void
}) {
  return (
    <PickRows
      label="Chess clock"
      value={String(value ?? 0)}
      options={[{ value: '0', ...none }, ...MINUTES.map((each) => ({ value: String(each), name: `${each} min`, facts: 'Each side' }))]}
      busy={disabled}
      onChoose={(minutes) => onChange(Number(minutes) || null)}
    />
  )
}

export const PLAYERS_CHOOSE = { name: 'Players choose', facts: 'Each table sets its own' }

/** The same limits behind one line of a form, where each table may choose its own. */
export function ClockLimitField({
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
  const [open, setOpen] = useState(false)
  return (
    <SetupPicker
      id={id}
      label="Chess clock"
      value={value ? clockLimitLabel(value) : PLAYERS_CHOOSE.name}
      align="end"
      disabled={disabled}
      className={SETUP_FIELD}
      open={open}
      onOpenChange={setOpen}
    >
      <div className="space-y-2 p-(--gutter)">
        <p className="rubric">Chess clock</p>
        <ClockLimitChoice
          value={value}
          none={PLAYERS_CHOOSE}
          onChange={(minutes) => {
            onChange(minutes)
            setOpen(false)
          }}
        />
      </div>
    </SetupPicker>
  )
}
