import type { OnboardingTarget } from '../onboardingTargets'

export type ChoiceOption<T extends string> = { value: T; name: string; count?: string; detail?: string; disabled?: boolean }

const COLUMNS: Record<number, string> = { 1: 'grid-cols-1', 2: 'grid-cols-2', 3: 'grid-cols-3' }
const WIDE_COLUMNS: Record<number, string> = { 2: 'sm:grid-cols-2', 3: 'sm:grid-cols-3' }

/**
 * One row from `sm` by default so three cards never leave an orphan; `columns` fixes the grid at every width instead.
 */
export function Choice<T extends string>({
  label,
  labelled = true,
  value,
  options,
  columns,
  disabled = false,
  onboarding,
  onChange,
}: {
  label: string
  /** Off where the heading above already says the label. */
  labelled?: boolean
  value: T | null
  options: ChoiceOption<T>[]
  columns?: 1 | 2 | 3
  disabled?: boolean
  onboarding?: OnboardingTarget
  onChange: (value: T) => void
}) {
  return (
    <fieldset data-onboarding={onboarding} className="space-y-1.5" disabled={disabled}>
      <legend className={labelled ? 'eyebrow' : 'sr-only'}>{label}</legend>
      <div className={`grid gap-2 ${columns ? COLUMNS[columns] : (WIDE_COLUMNS[options.length] ?? 'sm:grid-cols-2')}`}>
        {options.map((option) => (
          <button
            key={option.value}
            type="button"
            className={`flex min-h-14 flex-col justify-start gap-0.5 rounded-lg border px-3 py-2.5 text-left transition-colors disabled:cursor-not-allowed disabled:opacity-60 ${value === option.value ? 'border-parchment/70 bg-parchment/5' : 'border-edge hover:bg-raised'}`}
            aria-pressed={value === option.value}
            disabled={option.disabled}
            onClick={() => onChange(option.value)}
          >
            <span className="block text-sm font-semibold text-balance text-bone">{option.name}</span>
            {option.count ? (
              <span className={`readout block text-xs ${value === option.value ? 'text-parchment' : 'text-dim'}`}>{option.count}</span>
            ) : null}
            {option.detail ? <span className="block text-xs text-dim">{option.detail}</span> : null}
          </button>
        ))}
      </div>
    </fieldset>
  )
}
