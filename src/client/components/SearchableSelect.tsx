import { Combobox as ComboboxPrimitive } from '@base-ui/react/combobox'
import type { Virtualizer } from '@tanstack/react-virtual'
import { type ReactNode, type RefObject, useCallback, useImperativeHandle, useMemo, useRef, useState } from 'react'
import { cn } from '@/lib/utils'
import { LoaderCircle } from 'lucide-react'
import {
  Combobox,
  ComboboxAside,
  type ComboboxChangeReason,
  ComboboxCollection,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxGroup,
  ComboboxInput,
  ComboboxItem,
  ComboboxLabel,
  ComboboxList,
  ComboboxTrigger,
  ComboboxValue,
  useComboboxInSheet,
} from './Combobox'
import { FactionLabel, type FactionPresentation } from './FactionMark'
import { useVirtualRows } from './useVirtualRows'
import { matchesSearch } from '../text'
import { fuzzyNameScore, queryWords } from '../../core/datasheetSearch'
import { fadeY, useScrollFade, virtualFadePadding } from '../scrollEdges'

/**
 * `faction` is the faction mark and its name together, `icon` anything else in front of the label, and `detail` sits at
 * the end of the row.
 */
export type SearchableOption = {
  label: string
  value: string
  faction?: FactionPresentation
  icon?: ReactNode
  /** Visual label; search and accessible names still use `label`. */
  content?: ReactNode
  detail?: string
  description?: string
  /** Found by a search elsewhere, so it stays listed whatever was typed. */
  found?: boolean
}
export type SearchableGroup = { label: string; items: SearchableOption[] }
export const ungrouped = (items: SearchableOption[]): SearchableGroup[] => [{ label: '', items }]
type GroupedOption = SearchableOption & { group: string }
type Row = { kind: 'group'; label: string } | { kind: 'option'; option: GroupedOption; index: number }
/** The most options a sheet fits itself to; a longer list holds its height while a search narrows it. */
const SHORT_LIST = 8
type VirtualList = { virtualizer: Virtualizer<HTMLDivElement, Element>; rowOf: (index: number) => number }

type Props = {
  id?: string
  ariaLabel?: string
  groups: SearchableGroup[]
  value: string
  selectedFaction?: FactionPresentation
  onValueChange: (value: string) => void
  placeholder: string
  searchPlaceholder?: string
  className?: string
  popupClassName?: string
  disabled?: boolean
  loading?: boolean
  trigger?: ReactNode
  /** A custom trigger defaults to its end. */
  align?: 'start' | 'end'
  virtualized?: boolean
  /** Shown when no option matches; empty shows nothing. */
  emptyText?: string
  header?: ReactNode
  /** What the search box finds, for a list that searches beyond its options. */
  note?: string
  /** For a list that replaces another while the reader moves between levels. */
  defaultOpen?: boolean
  onOpenChange?: (open: boolean, reason: ComboboxChangeReason) => void
  /** For a list that also searches elsewhere. */
  onSearchChange?: (text: string) => void
}

export function SearchableSelect({
  id,
  ariaLabel,
  groups,
  value,
  selectedFaction,
  onValueChange,
  placeholder,
  searchPlaceholder = 'Search…',
  className,
  popupClassName,
  disabled = false,
  loading = false,
  trigger,
  align = trigger ? 'end' : 'start',
  virtualized = false,
  emptyText = 'No matches.',
  header,
  note,
  defaultOpen,
  onOpenChange,
  onSearchChange,
}: Props) {
  const options = useMemo(() => groups.flatMap((group) => group.items.map((option) => ({ ...option, group: group.label }))), [groups])
  const selected = options.find((option) => option.value === value) ?? null
  const filter = useMemo(() => forgivingFilter(options, virtualized ? matchesGroupedOption : matchesOption), [options, virtualized])
  const list = useRef<HTMLDivElement>(null)
  const fadedList = useScrollFade(fadeY, list)
  const virtual = useRef<VirtualList | null>(null)

  return (
    <Combobox
      disabled={disabled}
      items={virtualized ? options : groups}
      virtualized={virtualized}
      filter={filter}
      // Enter takes the first match, except where a search elsewhere may still show its last answers.
      autoHighlight={!onSearchChange}
      value={selected}
      onValueChange={(option) => {
        if (option) onValueChange(option.value)
      }}
      itemToStringLabel={(option) => option.label}
      itemToStringValue={(option) => option.value}
      isItemEqualToValue={(option, candidate) => option.value === candidate.value}
      defaultOpen={defaultOpen}
      onInputValueChange={onSearchChange ? (text) => onSearchChange(text) : undefined}
      onOpenChange={(open, reason) => {
        if (open && !virtualized) requestAnimationFrame(() => centreSelected(list.current))
        onOpenChange?.(open, reason)
      }}
      onItemHighlighted={(option, { reason, index }) => {
        const current = virtual.current
        if (!option || !current || reason === 'pointer') return
        queueMicrotask(() => current.virtualizer.scrollToIndex(index === 0 ? 0 : current.rowOf(index), { align: 'auto' }))
      }}
    >
      <ComboboxTrigger
        id={id}
        aria-label={ariaLabel}
        aria-busy={loading}
        className={cn(
          'flex h-8 w-full min-w-0 items-center justify-between gap-2 overflow-hidden rounded-lg border border-input bg-input/30 px-2.5 text-sm font-normal text-bone outline-none hover:bg-input/50 focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 data-popup-open:bg-input/50 data-placeholder:text-muted-foreground data-disabled:pointer-events-none data-disabled:opacity-50',
          trigger || loading ? '[&>svg:last-child]:hidden' : undefined,
          className,
        )}
      >
        {trigger ?? (
          // A row rather than a line of text, so a label led by a mark sits in the middle rather than on the text's
          // baseline.
          <span className="flex min-w-0 flex-1 items-center text-left">
            <ComboboxValue placeholder={<span className="truncate">{placeholder}</span>}>
              {selected ? selectedFaction ? <FactionLabel faction={selectedFaction} /> : <OptionLabel option={selected} /> : null}
            </ComboboxValue>
          </span>
        )}
        {loading ? <LoaderCircle className="size-4 shrink-0 animate-spin" aria-hidden /> : null}
      </ComboboxTrigger>
      <ComboboxContent
        title={ariaLabel ?? placeholder}
        long={Boolean(onSearchChange) || options.length > SHORT_LIST}
        align={align}
        className={cn(trigger ? 'w-72 min-w-64 max-w-[calc(100vw-2rem)]' : undefined, popupClassName)}
      >
        <ComboboxInput placeholder={searchPlaceholder} />
        {header ? <ComboboxAside>{header}</ComboboxAside> : null}
        {note ? (
          <ComboboxAside>
            <p className="border-b border-edge px-2.5 py-2 text-xs text-dim">{note}</p>
          </ComboboxAside>
        ) : null}
        {emptyText ? <ComboboxEmpty>{emptyText}</ComboboxEmpty> : null}
        <ComboboxList
          ref={virtualized ? list : fadedList}
          className={virtualized ? 'flex max-h-none flex-col overflow-visible p-0' : undefined}
        >
          {virtualized ? (
            <VirtualOptions handle={virtual} selected={value} />
          ) : (
            (group: SearchableGroup) => (
              <ComboboxGroup key={group.label} items={group.items} className="pb-1 last:pb-0">
                {group.label ? <ComboboxLabel className="eyebrow text-faint">{group.label}</ComboboxLabel> : null}
                <ComboboxCollection>
                  {(option: SearchableOption) => (
                    <ComboboxItem
                      key={option.value}
                      value={option}
                      aria-label={[option.label, option.detail, option.description].filter(Boolean).join(', ')}
                    >
                      <OptionContent option={option} />
                    </ComboboxItem>
                  )}
                </ComboboxCollection>
              </ComboboxGroup>
            )
          )}
        </ComboboxList>
      </ComboboxContent>
    </Combobox>
  )
}

/** `scrollIntoView` also scrolls every ancestor, which would move a page under the pointer that opened the select. */
export function centreSelected(container: HTMLElement | null) {
  const item = container?.querySelector<HTMLElement>('[data-selected]')
  if (!container || !item) return
  const offset = item.getBoundingClientRect().top - container.getBoundingClientRect().top
  container.scrollTop += offset - (container.clientHeight - item.offsetHeight) / 2
}

/** A row's detail can name what it holds, such as a unit's leaders, so search reads it too. */
const matchesOption = (option: SearchableOption, query: string) =>
  option.found === true || matchesSearch(`${option.label} ${option.detail ?? ''} ${option.description ?? ''}`, query)
/** Every search word must appear in the option or its group, so a faction name narrows a long flat list. */
const matchesGroupedOption = (option: GroupedOption, query: string) => matchesSearch(`${option.label} ${option.group}`, query)

/**
 * Falls back to names a slip of the keyboard away; asked one option at a time, so whether any matches is worked out
 * once per search.
 */
function forgivingFilter(options: readonly GroupedOption[], matches: (option: GroupedOption, query: string) => boolean) {
  let searched: string | null = null
  let direct = true
  let words: readonly string[] = []
  return (option: SearchableOption, query: string) => {
    const candidate = option as GroupedOption
    if (query !== searched) {
      searched = query
      words = queryWords(query)
      direct = options.some((each) => matches(each, query))
    }
    return direct ? matches(candidate, query) : fuzzyNameScore(words, `${candidate.label} ${candidate.group ?? ''}`) !== null
  }
}

/** The groups a search leaves, for a picker that draws its own rows but finds what this one would. */
export function searchGroups(groups: readonly SearchableGroup[], query: string): SearchableGroup[] {
  if (!query.trim()) return [...groups]
  const matches = forgivingFilter(
    groups.flatMap((group) => group.items.map((option) => ({ ...option, group: group.label }))),
    matchesOption,
  )
  return groups.flatMap((group) => {
    const items = group.items.filter((option) => matches({ ...option, group: group.label } as GroupedOption, query))
    return items.length ? [{ ...group, items }] : []
  })
}

/** A virtual list cannot nest options inside group elements, so headings become rows. */
function VirtualOptions({ handle, selected }: { handle: RefObject<VirtualList | null>; selected: string }) {
  const sheet = useComboboxInSheet()
  const filtered = ComboboxPrimitive.useFilteredItems<GroupedOption>()
  const scroller = useRef<HTMLDivElement | null>(null)
  const { rows, rowByIndex } = useMemo(() => {
    const built: Row[] = []
    const positions: number[] = []
    filtered.forEach((option, index) => {
      if (option.group && option.group !== filtered[index - 1]?.group) built.push({ kind: 'group', label: option.group })
      positions.push(built.length)
      built.push({ kind: 'option', option, index })
    })
    return { rows: built, rowByIndex: positions }
  }, [filtered])
  const [fadePadding] = useState(virtualFadePadding)
  const { items, totalSize, virtualizer } = useVirtualRows({
    count: rows.length,
    getScrollElement: () => scroller.current,
    estimateSize: (index) => (rows[index]?.kind === 'group' ? 28 : sheet ? 44 : 32),
    overscan: 12,
    scrollPaddingStart: fadePadding,
    scrollPaddingEnd: fadePadding,
  })
  useImperativeHandle(handle, () => ({ virtualizer, rowOf: (index) => rowByIndex[index] ?? 0 }), [virtualizer, rowByIndex])
  const initial = useRef({ filtered, rowByIndex, selected })
  // Runs once per opening, so the list opens at the current selection and later filtering keeps the scroll position.
  const attach = useCallback(
    (element: HTMLDivElement | null) => {
      scroller.current = element
      if (!element) return undefined
      virtualizer.measure()
      const opened = initial.current
      const index = opened.filtered.findIndex((option) => option.value === opened.selected)
      if (index >= 0) requestAnimationFrame(() => virtualizer.scrollToIndex(opened.rowByIndex[index]!, { align: 'center' }))
      const stop = fadeY(element)
      return () => {
        scroller.current = null
        stop?.()
      }
    },
    [virtualizer],
  )
  if (!rows.length) return null
  return (
    <div
      ref={attach}
      role="presentation"
      className={cn(
        'no-scrollbar overflow-y-auto overscroll-contain p-1',
        sheet ? 'min-h-0 flex-auto px-2.5' : 'max-h-[min(calc(--spacing(72)---spacing(9)),calc(var(--available-height)---spacing(9)))]',
      )}
    >
      <div role="presentation" className="relative w-full" style={{ height: totalSize }}>
        {items.map((item) => {
          const row = rows[item.index]!
          const position = { transform: `translateY(${item.start}px)` }
          return row.kind === 'group' ? (
            <div
              key={item.key}
              aria-hidden
              data-index={item.index}
              ref={virtualizer.measureElement}
              className="eyebrow absolute top-0 left-0 w-full px-2 pt-2 pb-1 text-faint"
              style={position}
            >
              {row.label}
            </div>
          ) : (
            <ComboboxItem
              key={item.key}
              index={row.index}
              value={row.option}
              data-index={item.index}
              ref={virtualizer.measureElement}
              aria-label={[row.option.label, row.option.group, row.option.detail].filter(Boolean).join(', ')}
              aria-setsize={filtered.length}
              aria-posinset={row.index + 1}
              className="absolute top-0 left-0"
              style={position}
            >
              <OptionContent option={row.option} />
            </ComboboxItem>
          )
        })}
      </div>
    </div>
  )
}

function OptionContent({ option }: { option: SearchableOption }) {
  if (option.description)
    return (
      <span className="flex min-w-0 flex-1 items-start gap-1.5">
        {option.icon ? <span className="mt-0.5 shrink-0">{option.icon}</span> : null}
        <span className="min-w-0 flex-1">
          <span className="block break-words">{option.label}</span>
          <span className="block text-xs break-words text-dim">{option.description}</span>
        </span>
      </span>
    )
  return (
    <>
      <OptionLabel option={option} />
      {option.detail ? <span className="ml-auto shrink-0 pl-3 text-xs text-dim">{option.detail}</span> : null}
    </>
  )
}

function OptionLabel({ option }: { option: SearchableOption }) {
  if (option.content) return option.content
  if (option.faction) return <FactionLabel faction={option.faction} />
  if (!option.icon) return <span className="truncate">{option.label}</span>
  return (
    <span className="inline-flex max-w-full min-w-0 items-center gap-1.5">
      {option.icon}
      <span className="truncate">{option.label}</span>
    </span>
  )
}
