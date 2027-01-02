import { Check, ChevronDown } from 'lucide-react'
import { type ReactNode, useState } from 'react'
import { cn } from '@/lib/utils'
import { type BattleSize, battleSizeOptionLabel, detachmentPointBudget, GAME_SIZES } from '../../core/battleFormat'
import { COMBAT_PATROL, PATROL_LIMIT } from '../../core/combatPatrol'
import type { OnboardingTarget } from '../onboardingTargets'
import { buttonClass } from './buttonClass'
import { Popover, PopoverContent, PopoverTrigger } from './Popover'

/** What a popover's and a sheet's own change details share. */
export type DismissDetails = { cancel: () => void; allowPropagation: () => void }

export const SETUP_PART =
  'flex min-h-9 min-w-0 items-center gap-1.5 rounded-md px-1.5 text-left text-xs text-bone outline-none hover:bg-raised focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-inset aria-expanded:bg-raised sm:min-h-7'
export const SETUP_CHOICE =
  'flex min-h-11 min-w-0 flex-1 items-center gap-3 bleed-px-1.5 py-1.5 text-left hover:bg-raised disabled:opacity-60'

/** A picker's opener where it is a form's field. */
export const SETUP_FIELD = buttonClass({
  variant: 'outline',
  className: 'h-10 shrink-0 justify-between px-3 text-sm font-normal sm:min-h-10',
})

export const SetupChevron = () => <ChevronDown className="size-3.5 shrink-0 text-faint print:hidden" aria-hidden />

export function ChoiceMark({ chosen }: { chosen: boolean }) {
  return (
    <span
      aria-hidden
      className={`grid size-5 shrink-0 place-items-center rounded-full border ${chosen ? 'border-parchment bg-parchment text-parchment-ink' : 'border-runner-hi'}`}
    >
      {chosen ? <Check className="size-3.5" strokeWidth={3} /> : null}
    </span>
  )
}

/** One fact of a setup and the picker behind it: a popover beside it, or a sheet from the foot of a phone. */
export function SetupPicker({
  label,
  value,
  shown,
  id,
  align = 'start',
  disabled,
  wide = false,
  onboarding,
  className,
  open,
  onOpenChange,
  children,
}: {
  label: string
  value: string
  shown?: ReactNode
  id?: string
  align?: 'start' | 'end'
  disabled?: boolean
  wide?: boolean
  onboarding?: OnboardingTarget
  className?: string
  open: boolean
  onOpenChange: (open: boolean, details: DismissDetails) => void
  children: ReactNode
}) {
  const trigger = (
    <button
      type="button"
      id={id}
      disabled={disabled}
      aria-label={`${label}: ${value}`}
      data-onboarding={onboarding}
      className={cn(SETUP_PART, className)}
    />
  )
  const face = (
    <>
      {shown ?? <span className="min-w-0">{value}</span>}
      <SetupChevron />
    </>
  )
  return (
    <Popover sheet open={open} onOpenChange={onOpenChange}>
      <PopoverTrigger render={trigger}>{face}</PopoverTrigger>
      <PopoverContent
        aria-label={label}
        align={align}
        className={cn(
          'flex max-h-(--available-height) max-w-[calc(100vw-1.5rem)] flex-col gap-0 overflow-y-auto p-0 [--gutter:--spacing(4)] min-[860px]:[--gutter:--spacing(3)]',
          wide ? 'w-2xl' : 'w-88',
        )}
      >
        {children}
      </PopoverContent>
    </Popover>
  )
}

export type PickOption<T extends string> = { value: T; name: string; facts?: string; ariaLabel?: string }

/** One value of a short list, each option a row with its facts at the right. */
export function PickRows<T extends string>({
  label,
  labelled = false,
  value,
  options,
  busy = false,
  onChoose,
}: {
  label: string
  /** Shows the label, where no heading above already says it. */
  labelled?: boolean
  value: T | null
  options: readonly PickOption<T>[]
  busy?: boolean
  onChoose: (value: T) => void
}) {
  return (
    <fieldset disabled={busy} className="min-w-0">
      <legend className={labelled ? 'eyebrow mb-1.5' : 'sr-only'}>{label}</legend>
      <div className="phone-bleed border-t border-edge">
        {options.map((option) => {
          const chosen = option.value === value
          return (
            <button
              key={option.value}
              type="button"
              aria-label={option.ariaLabel}
              aria-pressed={chosen}
              className={cn(SETUP_CHOICE, 'w-full border-b border-edge', chosen && 'bg-parchment/6')}
              onClick={() => onChoose(option.value)}
            >
              <ChoiceMark chosen={chosen} />
              <span className="min-w-0 flex-1 text-sm font-medium text-bone">{option.name}</span>
              {option.facts ? <span className="readout shrink-0 text-xs text-dim">{option.facts}</span> : null}
            </button>
          )
        })}
      </div>
    </fieldset>
  )
}

/** `sizes` is what the faction's rules version records; without a faction yet the usual allowances are read. */
export const battleSizeOptions = ({ sizes, limits }: { sizes?: readonly BattleSize[]; limits?: readonly number[] } = {}) =>
  GAME_SIZES.filter((size) => !limits || limits.includes(size.limit)).map((size): PickOption<string> => {
    const allowance = detachmentPointBudget(size.limit, sizes)
    return {
      value: String(size.limit),
      name: size.name,
      facts: `${size.limit.toLocaleString('en')} pts${allowance === null ? '' : ` · ${allowance} DP`}`,
      ariaLabel: battleSizeOptionLabel(size),
    }
  })

/** The battle sizes to choose from, and Combat Patrol where a new list can still be one. */
export function BattleSizeRows({
  limit,
  sizes,
  limits,
  patrols = false,
  busy,
  onChoose,
}: {
  limit: number
  sizes?: readonly BattleSize[]
  /** The sizes on offer where not every one is. */
  limits?: readonly number[]
  patrols?: boolean
  busy?: boolean
  onChoose: (limit: number) => void
}) {
  const patrol: PickOption<string> = { value: String(PATROL_LIMIT), name: COMBAT_PATROL, facts: 'A fixed force', ariaLabel: COMBAT_PATROL }
  return (
    <div className="mt-2">
      <PickRows
        label="Battle size"
        value={String(limit)}
        options={[...(patrols ? [patrol] : []), ...battleSizeOptions({ sizes, limits })]}
        busy={busy}
        onChoose={(value) => onChoose(Number(value))}
      />
    </div>
  )
}

/** A form's battle size, with whatever else sets its points beneath the sizes. */
export function BattleSizeField({
  id,
  value,
  disabled,
  align,
  className,
  children,
  onChoose,
  ...rows
}: Omit<Parameters<typeof BattleSizeRows>[0], 'patrols'> & {
  id: string
  value: string
  disabled?: boolean
  align?: 'start' | 'end'
  className?: string
  children?: ReactNode
}) {
  const [open, setOpen] = useState(false)
  return (
    <SetupPicker
      id={id}
      label="Battle size"
      value={value}
      align={align}
      disabled={disabled}
      className={cn(SETUP_FIELD, className)}
      open={open}
      onOpenChange={setOpen}
    >
      <div className="space-y-3 p-(--gutter)">
        <div>
          <p className="rubric">Battle size</p>
          <BattleSizeRows
            {...rows}
            onChoose={(limit) => {
              onChoose(limit)
              setOpen(false)
            }}
          />
        </div>
        {children}
      </div>
    </SetupPicker>
  )
}
