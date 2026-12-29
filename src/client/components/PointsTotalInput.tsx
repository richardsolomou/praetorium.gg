import type { ReactNode } from 'react'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { cn } from '@/lib/utils'

/** Empty plays the size's full points, which the placeholder shows. */
export function PointsTotalInput({
  id,
  limit,
  value,
  error,
  disabled,
  className,
  onChange,
}: {
  id: string
  limit: number
  value: string
  error: string | null
  disabled?: boolean
  className?: string
  onChange: (text: string) => void
}) {
  return (
    <Input
      id={id}
      aria-label="Points limit"
      inputMode="numeric"
      autoComplete="off"
      placeholder={String(limit)}
      value={value}
      disabled={disabled}
      aria-invalid={Boolean(error)}
      aria-describedby={error ? `${id}-error` : undefined}
      className={cn('h-11 w-28 shrink-0 text-base', className)}
      onChange={(event) => onChange(event.target.value)}
    />
  )
}

export function PointsTotalError({ id, error }: { id: string; error: string | null }) {
  if (!error) return null
  return (
    <p id={`${id}-error`} role="alert" className="mt-1.5 text-xs text-destructive">
      {error}
    </p>
  )
}

/** The points agreed in place of a battle size's own, under its sizes in a picker. */
export function PointsLimitField({
  children,
  ...input
}: Pick<Parameters<typeof PointsTotalInput>[0], 'id' | 'limit' | 'value' | 'error' | 'disabled' | 'onChange'> & {
  /** What sets the total, where typing it is not enough. */
  children?: ReactNode
}) {
  return (
    <>
      <Label className="eyebrow block" htmlFor={input.id}>
        Points limit
      </Label>
      <div className="mt-1 flex items-center gap-2">
        <PointsTotalInput {...input} className="min-w-0 flex-1" />
        {children}
      </div>
      <PointsTotalError id={input.id} error={input.error} />
    </>
  )
}
