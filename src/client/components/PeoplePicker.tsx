import { Check, Search } from 'lucide-react'
import { useEffect, useId, useRef, type ComponentProps, type ReactNode } from 'react'
import { cn } from '@/lib/utils'
import { groupBy } from '../../core/collections'
import { fadeX, useScrollFade } from '../scrollEdges'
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

/** The most options a player swipes through before the row also offers a search. */
const SWIPED = 12
const TILE =
  'flex h-auto w-19 shrink-0 snap-start flex-col items-center justify-start gap-1.5 rounded-lg border-0 bg-transparent px-1 py-2 text-center text-xs outline-none hover:bg-raised focus-visible:ring-3 focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-60'
const FACE = 'grid size-11 place-items-center rounded-full bg-raised text-dim inset-ring-1 inset-ring-runner'

/** Picks one of the people or groups given, the likeliest first, as a row of faces to swipe through. */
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
  const row = useRef<HTMLDivElement>(null)
  const ref = useScrollFade(fadeX, row)
  useEffect(() => {
    const faces = row.current
    const face = [...(faces?.querySelectorAll<HTMLElement>('[data-face]') ?? [])].find(({ dataset }) => dataset.face === value)
    if (!faces || !face) return
    // One found by searching, or picked before, can be past the edge. Only the row moves, never the dialog it is in.
    const [seen, own] = [faces.getBoundingClientRect(), face.getBoundingClientRect()]
    if (own.left < seen.left || own.right > seen.right) faces.scrollLeft += own.left - seen.left - (seen.width - own.width) / 2
  }, [value])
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
      <div
        ref={ref}
        // A mouse has no way to swipe, so it gets a scrollbar.
        className="-mx-(--gutter) -my-1 flex snap-x scroll-px-(--gutter) [scrollbar-width:none] overflow-x-auto overscroll-x-contain px-3 py-1 pointer-fine:[scrollbar-width:thin]"
      >
        {options.length > SWIPED ? (
          <SearchableSelect
            ariaLabel={label}
            groups={groups}
            value={value ?? ''}
            onValueChange={onChange}
            placeholder="Search"
            searchPlaceholder={searchPlaceholder}
            disabled={disabled}
            className={cn(TILE, 'overflow-visible text-dim')}
            trigger={
              <>
                <span className={FACE}>
                  <Search aria-hidden className="size-5" />
                </span>
                <span className="leading-tight">Search</span>
              </>
            }
          />
        ) : null}
        {options.map((option) => {
          const chosen = option.value === value
          return (
            <button
              key={option.value}
              type="button"
              data-face={option.value}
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
      </div>
      {detail ? <p className="text-sm text-dim">{detail}</p> : null}
    </div>
  )
}
