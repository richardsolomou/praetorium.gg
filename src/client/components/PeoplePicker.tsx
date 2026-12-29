import { Check, Search } from 'lucide-react'
import { useId, type ComponentProps, type ReactNode } from 'react'
import { cn } from '@/lib/utils'
import { groupBy } from '../../core/collections'
import { AvatarStack } from './AvatarStack'
import { SearchableSelect, type SearchableOption } from './SearchableSelect'

type PickerOption = {
  value: string
  name: string
  /** Whose faces stand for it; `icon` stands in for an option that is nobody. */
  people?: ComponentProps<typeof AvatarStack>['people']
  icon?: ReactNode
  description?: string
  /** The heading it is listed under in the search. */
  group?: string
}

const SHOWN = 5
const TILE =
  'flex h-auto min-w-0 flex-col items-center justify-start gap-1.5 rounded-lg border-0 bg-transparent px-1 py-2 text-center text-xs outline-none hover:bg-raised focus-visible:ring-3 focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-60'
const FACE = 'grid size-11 place-items-center rounded-full bg-raised text-dim inset-ring-1 inset-ring-runner'

/** Picks one of the people or groups given, the likeliest first as faces to press and the rest by searching. */
export function PeoplePicker({
  label,
  value,
  options,
  detail,
  searchPlaceholder,
  disabled = false,
  onChange,
}: {
  label: string
  value: string | null
  options: readonly PickerOption[]
  detail?: ReactNode
  searchPlaceholder: string
  disabled?: boolean
  onChange: (value: string) => void
}) {
  const id = useId()
  const fits = options.length <= SHOWN
  const first = options.slice(0, fits ? SHOWN : SHOWN - 1)
  const picked = options.find((option) => option.value === value)
  const shown = picked && !first.includes(picked) ? [...first.slice(0, -1), picked] : first
  const groups = [...groupBy(options, (option) => option.group ?? '')].map(([heading, items]) => ({
    label: heading,
    items: items.map((option): SearchableOption => ({
      value: option.value,
      label: option.name,
      description: option.description,
      icon: option.people ? <AvatarStack people={option.people} className="size-7 text-3xs" /> : undefined,
    })),
  }))
  return (
    // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- A fieldset can't be named by a paragraph.
    <div role="group" aria-labelledby={id} className="space-y-1">
      <p id={id} className="eyebrow">
        {label}
      </p>
      <div className="-mx-1 grid grid-cols-5">
        {shown.map((option) => {
          const chosen = option.value === value
          return (
            <button
              key={option.value}
              type="button"
              aria-pressed={chosen}
              disabled={disabled}
              className={cn(TILE, chosen ? 'font-semibold text-bone' : 'text-dim')}
              onClick={() => onChange(option.value)}
            >
              <span className={cn('relative rounded-full', chosen && 'outline-2 outline-offset-2 outline-parchment')}>
                {option.people ? <AvatarStack people={option.people} /> : <span className={FACE}>{option.icon}</span>}
                {chosen ? (
                  <span
                    aria-hidden
                    className="absolute -right-1.5 -bottom-1 grid size-4.5 place-items-center rounded-full bg-parchment text-void"
                  >
                    <Check className="size-3" strokeWidth={3} />
                  </span>
                ) : null}
              </span>
              <span className="line-clamp-2 w-full leading-tight break-words">{option.name}</span>
            </button>
          )
        })}
        {fits ? null : (
          <SearchableSelect
            ariaLabel={label}
            groups={groups}
            value={value ?? ''}
            onValueChange={onChange}
            placeholder="More"
            searchPlaceholder={searchPlaceholder}
            disabled={disabled}
            className={cn(TILE, 'overflow-visible text-dim')}
            trigger={
              <>
                <span className={FACE}>
                  <Search aria-hidden className="size-5" />
                </span>
                <span className="leading-tight">More</span>
              </>
            }
          />
        )}
      </div>
      {detail ? <p className="text-sm text-dim">{detail}</p> : null}
    </div>
  )
}
