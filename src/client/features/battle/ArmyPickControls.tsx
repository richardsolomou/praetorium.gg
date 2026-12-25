import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'
import { pressedClass } from '../../components/pressedClass'

/** How or when a pick was made, small beside its name on the chip. */
export function PickMark({ children }: { children: ReactNode }) {
  return <span className="text-[0.6875rem] opacity-75">{children}</span>
}

/** A pick that stands, as a chip with nothing to press. */
export function HeldPick({ name, over = false, mark, children }: { name: string; over?: boolean; mark?: string; children: ReactNode }) {
  return (
    <span
      aria-label={name}
      className={cn(
        pressedClass,
        'inline-flex items-center gap-1.5 rounded-md border border-primary bg-primary/15 text-primary',
        over && 'border-destructive/50 text-destructive',
      )}
    >
      {children}
      {mark ? <PickMark>{mark}</PickMark> : null}
    </span>
  )
}

/** Whether this moment's pick is chosen or rolled, for a rule with dice. */
export function ChooseOrRolled({
  choose,
  roll,
  rolled,
  legend,
  title,
  disabled,
  className,
  onChange,
}: {
  choose: number
  roll: number
  rolled: boolean
  legend: string
  title?: string
  disabled: boolean
  className?: string
  onChange: (rolled: boolean) => void
}) {
  return (
    <fieldset className={cn('m-0 inline-flex min-w-0 overflow-hidden rounded-md border border-edge p-0', className)} title={title}>
      <legend className="sr-only">{legend}</legend>
      {[false, true].map((value) => (
        <button
          key={String(value)}
          type="button"
          aria-pressed={rolled === value}
          disabled={disabled}
          className="min-h-8 px-2.5 text-xs text-dim aria-pressed:bg-primary/15 aria-pressed:text-primary"
          onClick={() => onChange(value)}
        >
          {value ? `Rolled ${roll}` : `Choose ${choose}`}
        </button>
      ))}
    </fieldset>
  )
}
