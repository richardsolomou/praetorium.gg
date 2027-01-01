import type { LucideIcon } from 'lucide-react'
import { useId } from 'react'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { cn } from '@/lib/utils'

/** The current segment is raised and underlined in green. */
export const SEGMENT =
  'rounded-none font-semibold text-dim hover:bg-transparent hover:text-bone aria-pressed:bg-raised aria-pressed:text-bone aria-pressed:shadow-[inset_0_-2px_0_var(--color-parchment)]'

type Segment<T extends string> = { value: T; name: string; count?: string; icon?: LucideIcon; detail?: string; disabled?: boolean }

/** A choice whose options fit one row, which explains only the one chosen. */
export function Segments<T extends string>({
  label,
  value,
  options,
  detail = options.find((option) => option.value === value)?.detail,
  disabled,
  onChange,
}: {
  label: string
  value: T
  options: readonly Segment<T>[]
  /** Said whichever is chosen, in place of the chosen one's own. */
  detail?: string
  disabled?: boolean
  onChange: (value: T) => void
}) {
  const id = useId()
  return (
    <div className="space-y-1.5">
      <p id={id} className="eyebrow">
        {label}
      </p>
      <ToggleGroup
        aria-labelledby={id}
        aria-describedby={detail ? `${id}-detail` : undefined}
        value={[value]}
        disabled={disabled}
        spacing={0}
        className="w-full items-stretch overflow-hidden shadow-[inset_0_0_0_1px_var(--color-edge)]"
        onValueChange={([next]) => next && onChange(next as T)}
      >
        {options.map(({ value: option, name, count, icon: Icon, disabled: closed }) => (
          <ToggleGroupItem
            key={option}
            value={option}
            disabled={closed}
            className={cn(
              SEGMENT,
              'h-auto min-h-11 min-w-0 shrink flex-col gap-0.5 px-1! py-2 whitespace-normal',
              // Named options take the width of their words, so the longest keeps to one line on a phone.
              Icon ? 'flex-auto justify-start gap-1.5' : 'flex-1',
            )}
          >
            {Icon ? <Icon aria-hidden className="size-5 group-aria-pressed/toggle:text-parchment" /> : null}
            <span className={cn('leading-tight text-balance', Icon && 'text-xs')}>{name}</span>
            {count ? <span className="readout text-xs font-normal text-dim">{count}</span> : null}
          </ToggleGroupItem>
        ))}
      </ToggleGroup>
      {detail ? (
        <p id={`${id}-detail`} className="text-sm text-dim">
          {detail}
        </p>
      ) : null}
    </div>
  )
}
