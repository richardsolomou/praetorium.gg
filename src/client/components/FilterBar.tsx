import type { OnboardingTarget } from '../onboardingTargets'
import { Ban, Check, ChevronDown, ListFilter, Minus, SlidersHorizontal, X } from 'lucide-react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { Drawer, DrawerClose, DrawerContent, DrawerFooter, DrawerHeader, DrawerTitle, DrawerTrigger } from '@/components/ui/drawer'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { cn } from '@/lib/utils'
import {
  facetActive,
  listPreferencesSchema,
  PERIODS,
  type Facet,
  type ListFilterScope,
  type ListPreferences,
  type Period,
  type PeriodFilter,
} from '../../core/listFilter'
import { tallyOf } from '../../core/facetCounts'
import { setListFilterPreferences } from '../functions'
import { listFilterPreferencesQuery, meQuery } from '../queries'
import { listFilterPreferencesKey } from '../queries/queryKeys'
import { parseStored, useStoredValue, writeStoredValue } from '../storedValue'
import { matchesSearch, shareLabel } from '../text'
import { FactionMark } from './FactionMark'
import { SearchField } from './SearchField'
import type { SearchableGroup, SearchableOption } from './SearchableSelect'
import { filterPreferencesKey } from './filterPreferences'
import { DropdownMenuCheckboxItem, DropdownMenuItem, DropdownMenuLabel } from './Menu'
import { DisclosureChevron } from './DisclosureChevron'
import { pressedClass } from './pressedClass'

export type FilterDimension = {
  key: string
  label: string
  groups: SearchableGroup[]
  /** Shown in the bar until the player chooses otherwise; the rest wait in Customise. */
  pinned?: boolean
  /** A row can carry several of its values, so choosing several can ask for all of them rather than any. */
  multiple?: boolean
  /** Why no row could carry this value beside `others` as well, when asking for all of them. */
  refuse?: (value: string, others: readonly string[]) => string | null
  /** Why this value cannot be chosen however the others are matched, such as when no list has it beside the other filters. */
  unavailable?: (value: string) => string | null
  /** A button beside each value `offers` it for that refines it, as a unit's loadout refines the unit. */
  edit?: { label: (option: SearchableOption) => string; onEdit: (value: string) => void; offers: (value: string) => boolean }
  /** For a filter over published lists: how much of them takes each value, null where they are too few to say. */
  shares?: FilterShares
}
/** `lists` is how many every share is of, where they share one total. */
export type FilterShares = { of: (count: number, value: string) => number | null; note: string; lists?: number }

const SEARCHABLE_FROM = 8
const SEARCH_SETTLE_MS = 250
const PERIOD_LABEL: Record<Period, string> = { '7d': 'Last 7 days', '30d': 'Last 30 days', '90d': 'Last 90 days', '1y': 'Last year' }

/**
 * What this player keeps in the bar, per list.
 *
 * Browser storage is what renders, so a visitor and an offline page work the same. A signed-in player's account is the
 * authority over it: its copy replaces this device's, and a list the account has never heard of takes this device's.
 */
function usePreferences(scope: ListFilterScope) {
  const key = filterPreferencesKey(scope)
  const stored = useStoredValue(key)
  const preferences: ListPreferences = parseStored(listPreferencesSchema, stored) ?? { pinned: null }
  const queryClient = useQueryClient()
  const { data: me } = useQuery(meQuery())
  const { data: account } = useQuery({ ...listFilterPreferencesQuery(), enabled: Boolean(me) })
  const { mutate } = useMutation({
    mutationFn: (next: ListPreferences) => setListFilterPreferences({ data: { scope, preferences: next } }),
    onError: () => {
      toast.error('Could not save that to your account.')
      void queryClient.invalidateQueries({ queryKey: listFilterPreferencesKey() })
    },
  })
  const keep = useCallback(
    (next: ListPreferences) => {
      void queryClient.cancelQueries({ queryKey: listFilterPreferencesKey() })
      queryClient.setQueryData(listFilterPreferencesQuery().queryKey, (current) => ({ ...current, [scope]: next }))
      mutate(next)
    },
    [mutate, queryClient, scope],
  )
  const signedIn = Boolean(me)
  const kept = account?.[scope]
  // A refused upload refetches an account still without this list, which must not ask again.
  const uploaded = useRef(false)
  useEffect(() => {
    if (!signedIn || !account) return
    if (kept) {
      const held = JSON.stringify(kept)
      if (held !== stored) writeStoredValue(key, held)
      return
    }
    const device = parseStored(listPreferencesSchema, stored)
    if (uploaded.current || !device?.pinned) return
    uploaded.current = true
    keep(device)
  }, [signedIn, account, kept, stored, key, keep])
  return [
    preferences,
    (next: ListPreferences) => {
      writeStoredValue(key, JSON.stringify(next))
      if (me) keep(next)
    },
  ] as const
}

const optionsOf = (groups: SearchableGroup[]) => groups.flatMap((group) => group.items)

function periodLabel({ period, from, to }: PeriodFilter) {
  if (period) return PERIOD_LABEL[period]
  if (from && to) return `${from} to ${to}`
  if (from) return `From ${from}`
  return to ? `Until ${to}` : null
}

/**
 * A filter whose choices each say how many rows they would leave beside the other filters, a choice leaving none refused
 * with `refusal`. While the count is unknown no choice says a number, rather than one that may be wrong. `shares`
 * adds how much of the lists each is, in the order the choices already have: ranking them would read as advice.
 */
export function countedDimension(
  dimension: FilterDimension,
  tally: Readonly<Record<string, number>> | undefined,
  refusal: string,
  shares?: FilterShares,
): FilterDimension {
  return {
    ...dimension,
    unavailable: tally ? (value) => (tallyOf(tally, value) ? null : refusal) : undefined,
    groups: dimension.groups.map((group) => ({
      ...group,
      items: group.items.map((item) => ({ ...item, detail: tally ? String(tallyOf(tally, item.value)) : undefined })),
    })),
    ...(tally && shares ? { shares } : {}),
  }
}

/**
 * The search, filters and sort every battle and roster list narrows by.
 *
 * Inline rather than in a dialog, so what is narrowing the list stays on screen beside it. A phone keeps only the filters
 * in use inline and gathers the rest in a sheet, so the list itself starts on the first screen. Excluded values use the
 * struck line form, the same as a discarded mission card, so "not this" never reads as a selection.
 */
export function FilterBar({
  scope,
  label,
  query,
  onQuery,
  placeholder,
  maxQueryLength,
  dimensions,
  value,
  onPressStart,
  onChange,
  period,
  onClear,
  sort,
  summary,
  updating = false,
  onboarding,
}: {
  /** Which list's preferences these are; different tabs offer different filters. */
  scope: ListFilterScope
  label: string
  query: string
  onQuery: (query: string) => void
  placeholder: string
  maxQueryLength: number
  dimensions: FilterDimension[]
  /** Every facet the list applies, which Clear filters empties. */
  value: Record<string, Facet | undefined>
  /** A choice is being pressed down, so a list can have its rows ready by the time `onChange` says it was chosen. A scroll starts the same way. */
  onPressStart?: (key: string, facet: Facet | undefined) => void
  onChange: (key: string, facet: Facet | undefined) => void
  period?: { label: string; value: PeriodFilter; onChange: (next: PeriodFilter) => void }
  /** Empties the search, the filters and the period; anything else the list keeps, such as its sort, stays. */
  onClear: () => void
  sort?: ReactNode
  summary?: ReactNode
  /** The list still shows what it held before the last change. Only announced: a word in the row would push the list down. */
  updating?: boolean
  /** The guide step that points at these filters, where a page has one. */
  onboarding?: OnboardingTarget
}) {
  const [preferences, save] = usePreferences(scope)
  const periodActive = Boolean(period && periodLabel(period.value))
  // Every facet the list applies counts, even one this view offers no pill for, such as a shared link's result on Public.
  const active = Boolean(query) || periodActive || Object.values(value).some(facetActive)
  const isPinned = (dimension: FilterDimension) => preferences.pinned?.includes(dimension.key) ?? Boolean(dimension.pinned)
  // A filter in use always shows, or a shared link could narrow the list with nothing on screen to say so.
  const shown = dimensions.filter(
    (dimension) => facetActive(value[dimension.key]) || (isPinned(dimension) && optionsOf(dimension.groups).length),
  )
  const pinnable = dimensions.filter((dimension) => optionsOf(dimension.groups).length)
  const periodPinned = period ? (preferences.pinned?.includes('period') ?? true) : false
  const inUse = shown.filter((dimension) => facetActive(value[dimension.key])).length + Number(periodActive)
  const togglePin = (key: string, on: boolean) => {
    const current = preferences.pinned ?? [
      ...dimensions.filter((dimension) => dimension.pinned).map((dimension) => dimension.key),
      'period',
    ]
    save({ ...preferences, pinned: on ? [...current, key] : current.filter((pinned) => pinned !== key) })
  }

  return (
    <fieldset data-filter-bar={scope} data-onboarding={onboarding} aria-label={`${label} filters`} className="min-w-0 space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <SettledSearch
          value={query}
          onChange={onQuery}
          placeholder={placeholder}
          label={`Search ${label.toLowerCase()}s`}
          maxLength={maxQueryLength}
        />
        <FilterSheet
          dimensions={pinnable}
          value={value}
          onPressStart={onPressStart}
          onChange={onChange}
          period={period}
          inUse={inUse}
          onClear={onClear}
        />
        <DropdownMenu>
          <DropdownMenuTrigger render={<Button variant="outline" className="max-sm:hidden" aria-label="Customise filters" />}>
            <SlidersHorizontal />
            <span className="max-sm:sr-only">Customise</span>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-56">
            <DropdownMenuGroup>
              <DropdownMenuLabel>Show in the bar</DropdownMenuLabel>
              {pinnable.map((dimension) => (
                <DropdownMenuCheckboxItem
                  key={dimension.key}
                  checked={isPinned(dimension)}
                  onCheckedChange={(on) => togglePin(dimension.key, on)}
                >
                  {dimension.label}
                </DropdownMenuCheckboxItem>
              ))}
              {period ? (
                <DropdownMenuCheckboxItem checked={periodPinned} onCheckedChange={(on) => togglePin('period', on)}>
                  {period.label}
                </DropdownMenuCheckboxItem>
              ) : null}
            </DropdownMenuGroup>
            <DropdownMenuSeparator />
            <DropdownMenuItem disabled={preferences.pinned === null} onClick={() => save({ ...preferences, pinned: null })}>
              Reset to default
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
        {sort}
      </div>
      <output className="sr-only">{updating ? 'Updating…' : ''}</output>
      <div className={cn('flex flex-wrap items-center gap-1.5', !inUse && !active && !summary && 'max-sm:hidden')}>
        {shown.map((dimension) => (
          <FacetPill
            key={dimension.key}
            dimension={dimension}
            facet={value[dimension.key]}
            onPressStart={(facet) => onPressStart?.(dimension.key, facet)}
            onChange={(facet) => onChange(dimension.key, facet)}
          />
        ))}
        {period && (periodPinned || periodActive) ? <PeriodPill {...period} /> : null}
        {active ? (
          <Button variant="ghost" size="sm" onClick={onClear}>
            Clear filters
          </Button>
        ) : null}
        {summary ? <span className="readout ml-auto text-xs text-dim">{summary}</span> : null}
      </div>
    </fieldset>
  )
}

/** A list dimmed while `updating`, after a moment, so an answer that comes at once never flickers. */
export const updatingClass = (updating: boolean) => cn('transition-opacity duration-150', updating && 'opacity-60 delay-200')

/** Holds each keystroke here, so typing never re-reads the list or rewrites the address per letter. */
function SettledSearch({
  value,
  onChange,
  placeholder,
  label,
  maxLength,
}: {
  value: string
  onChange: (value: string) => void
  placeholder: string
  label: string
  maxLength: number
}) {
  const [typed, setTyped] = useState(value)
  const [settled, setSettled] = useState(value)
  if (settled !== value) {
    setSettled(value)
    setTyped(value)
  }
  useEffect(() => {
    if (typed === value) return
    const timer = setTimeout(() => onChange(typed), SEARCH_SETTLE_MS)
    return () => clearTimeout(timer)
  }, [typed, value, onChange])
  return (
    <SearchField
      value={typed}
      onChange={setTyped}
      placeholder={placeholder}
      label={label}
      clearLabel="Clear search"
      maxLength={maxLength}
      className="min-w-28 flex-1 sm:min-w-48"
    />
  )
}

const pillClass = (on: boolean) =>
  cn(
    'inline-flex h-8 max-w-[min(20rem,calc(100vw-4rem))] items-center gap-1.5 border px-2.5 text-xs font-semibold transition-colors',
    on ? 'border-parchment/60 bg-parchment/12 text-bone' : 'border-runner text-dim hover:border-runner-hi hover:text-bone',
  )

function FacetPill({
  dimension,
  facet,
  onPressStart,
  onChange,
}: {
  dimension: FilterDimension
  facet: Facet | undefined
  onPressStart: (facet: Facet | undefined) => void
  onChange: (facet: Facet | undefined) => void
}) {
  const on = facetActive(facet)
  const options = optionsOf(dimension.groups)
  const labelOf = (value: string) => options.find((option) => option.value === value)?.label ?? value
  const first = on ? (facet.in[0] ?? facet.out[0]!) : null
  const count = on ? facet.in.length + facet.out.length : 0
  const more = count > 1 ? ` ${facet?.all ? 'with' : 'or'} ${count - 1} more` : ''
  const name = first === null ? dimension.label : `${dimension.label}: ${labelOf(first)}${more}`
  return (
    <span className={cn('inline-flex', !on && 'max-sm:hidden')} data-filter={dimension.key}>
      <Popover>
        <PopoverTrigger
          render={<button type="button" aria-label={name} className={cn(pillClass(on), on ? 'rounded-l-lg border-r-0' : 'rounded-lg')} />}
        >
          <span className={cn('shrink-0 whitespace-nowrap', on && 'text-dim')}>{dimension.label}</span>
          {first !== null ? (
            <span className={cn('truncate', facet?.in[0] === undefined && 'text-discarded line-through')}>
              {labelOf(first)}
              <MoreChosen facet={facet!} count={count} />
            </span>
          ) : (
            <ChevronDown className="size-3.5 shrink-0" aria-hidden />
          )}
        </PopoverTrigger>
        <PopoverContent
          align="start"
          className="max-h-[min(26rem,var(--available-height))] w-max min-w-72 max-w-[min(32rem,calc(100vw-1.5rem))] gap-2 overflow-y-auto"
        >
          <FacetChoices dimension={dimension} facet={facet} onPressStart={onPressStart} onChange={onChange} />
        </PopoverContent>
      </Popover>
      {on ? (
        <button
          type="button"
          aria-label={`Clear ${dimension.label}`}
          onClick={() => onChange(undefined)}
          className={cn(pillClass(true), 'rounded-r-lg px-1.5 hover:text-bone')}
        >
          <X className="size-3.5" aria-hidden />
        </button>
      ) : null}
    </span>
  )
}

/**
 * Every filter on a phone, each opening the same choices its pill would. It replaces Customise there: with the whole
 * set one press away, nothing needs pinning.
 */
function FilterSheet({
  dimensions,
  value,
  onPressStart,
  onChange,
  period,
  inUse,
  onClear,
}: {
  dimensions: FilterDimension[]
  value: Record<string, Facet | undefined>
  onPressStart?: (key: string, facet: Facet | undefined) => void
  onChange: (key: string, facet: Facet | undefined) => void
  period?: { label: string; value: PeriodFilter; onChange: (next: PeriodFilter) => void }
  inUse: number
  onClear: () => void
}) {
  return (
    <Drawer>
      <DrawerTrigger
        render={<Button variant="outline" className="sm:hidden" aria-label={inUse ? `Filters, ${inUse} in use` : 'Filters'} />}
      >
        <ListFilter />
        {inUse ? <span className="chip readout">{inUse}</span> : null}
      </DrawerTrigger>
      <DrawerContent>
        <DrawerHeader className="flex-row items-center justify-between text-left">
          <DrawerTitle className="rubric">Filters</DrawerTitle>
          {inUse ? (
            <Button variant="ghost" size="sm" onClick={onClear}>
              Clear filters
            </Button>
          ) : null}
        </DrawerHeader>
        {/* Its rules run to the drawer's edges, each filter's text kept on the drawer's padding. */}
        <div className="min-h-0 flex-1 overflow-y-auto px-(--gutter) py-2 [--gutter:--spacing(4)]">
          <div className="phone-bleed divide-y divide-edge">
            {dimensions.map((dimension) => (
              <SheetSection
                key={dimension.key}
                label={dimension.label}
                chosen={<FacetSummary dimension={dimension} facet={value[dimension.key]} />}
              >
                <FacetChoices
                  dimension={dimension}
                  facet={value[dimension.key]}
                  onPressStart={(facet) => onPressStart?.(dimension.key, facet)}
                  onChange={(facet) => onChange(dimension.key, facet)}
                />
              </SheetSection>
            ))}
            {period ? (
              <SheetSection label={period.label} chosen={periodLabel(period.value)}>
                <PeriodChoices {...period} />
              </SheetSection>
            ) : null}
          </div>
        </div>
        <DrawerFooter className="pt-2">
          <DrawerClose render={<Button />}>Done</DrawerClose>
        </DrawerFooter>
      </DrawerContent>
    </Drawer>
  )
}

function SheetSection({ label, chosen, children }: { label: string; chosen: ReactNode; children: ReactNode }) {
  return (
    <Collapsible className="bleed-px-0">
      <CollapsibleTrigger className="group flex min-h-11 w-full items-center gap-2 text-left text-sm font-semibold text-bone">
        <DisclosureChevron />
        <span className="shrink-0">{label}</span>
        <span className="min-w-0 flex-1 truncate text-right text-xs font-normal">{chosen}</span>
      </CollapsibleTrigger>
      <CollapsibleContent className="grid gap-2 pb-3">{children}</CollapsibleContent>
    </Collapsible>
  )
}

/** The first choice in a filter and how many more, struck through when it rules a value out. */
function FacetSummary({ dimension, facet }: { dimension: FilterDimension; facet: Facet | undefined }) {
  if (!facetActive(facet)) return null
  const first = facet.in[0] ?? facet.out[0]!
  const count = facet.in.length + facet.out.length
  return (
    <>
      <span className={cn(facet.in[0] === undefined && 'text-discarded line-through')}>
        {optionsOf(dimension.groups).find((option) => option.value === first)?.label ?? first}
      </span>
      <MoreChosen facet={facet} count={count} />
    </>
  )
}

/** How many more choices a filter holds, joined with `&` when a row must carry every one. */
function MoreChosen({ facet, count }: { facet: Facet; count: number }) {
  return count > 1 ? (
    <span className="readout ml-1 text-dim">
      {facet.all ? '&' : '+'}
      {count - 1}
    </span>
  ) : null
}

/** Pressing a row chooses it and the ban beside it rules it out; choosing several means any of them, or all of them where a row can carry several. */
function FacetChoices({
  dimension,
  facet,
  onPressStart,
  onChange,
}: {
  dimension: FilterDimension
  facet: Facet | undefined
  onPressStart: (facet: Facet | undefined) => void
  onChange: (facet: Facet | undefined) => void
}) {
  const [typed, setTyped] = useState('')
  const included = facet?.in ?? []
  const excluded = facet?.out ?? []
  const all = facet?.all === true
  const facetOf = (nextIn: string[], nextOut: string[], nextAll = all): Facet | undefined =>
    nextIn.length || nextOut.length || nextAll ? { in: nextIn, out: nextOut, ...(nextAll ? { all: true } : {}) } : undefined
  const without = (list: string[], value: string) => list.filter((entry) => entry !== value)
  const toggledIn = (value: string) =>
    facetOf(included.includes(value) ? without(included, value) : [...included, value], without(excluded, value))
  const toggledOut = (value: string) =>
    facetOf(without(included, value), excluded.includes(value) ? without(excluded, value) : [...excluded, value])
  const refusalOf = (value: string, nextAll = all) => (nextAll ? (dimension.refuse?.(value, without(included, value)) ?? null) : null)
  const allRefused = included.some((value) => refusalOf(value, true))
  // What was already chosen leads, read once as the choices open, so pressing a row never moves it out from under the pointer.
  const [held] = useState(() => new Set([...included, ...excluded]))
  // What is ruled out is no part of the lists the shares are of, so it says only its count.
  const shareOf = (option: SearchableOption) =>
    excluded.includes(option.value) ? null : (dimension.shares?.of(Number(option.detail), option.value) ?? null)
  // Bars compare the choices with each other: among dozens of factions even the most taken is a sliver of the whole.
  const longest = Math.max(0, ...optionsOf(dimension.groups).map((option) => shareOf(option) ?? 0))
  const seen = new Set<string>()
  const groups = [{ label: 'Selected', items: optionsOf(dimension.groups).filter((option) => held.has(option.value)) }, ...dimension.groups]
    .map((group) => ({
      ...group,
      items: group.items.filter((option) => {
        if (seen.has(option.value) || !matchesSearch(option.label, typed)) return false
        seen.add(option.value)
        return true
      }),
    }))
    .filter((group) => group.items.length)

  return (
    <>
      {optionsOf(dimension.groups).length >= SEARCHABLE_FROM ? (
        <SearchField
          value={typed}
          onChange={setTyped}
          placeholder={`Find ${dimension.label.toLowerCase()}…`}
          label={`Find ${dimension.label.toLowerCase()}`}
          clearLabel="Clear"
        />
      ) : null}
      {dimension.multiple ? (
        // Always drawn and kept once the last value is cleared, so choosing never moves the list or forgets the choice.
        <ToggleGroup
          value={[all ? 'all' : 'any']}
          onValueChange={(value) => {
            if (value[0]) onChange(facetOf(included, excluded, value[0] === 'all'))
          }}
          variant="outline"
          size="sm"
          spacing={1}
          aria-label={`Match ${dimension.label.toLowerCase()}`}
        >
          <ToggleGroupItem value="any" className={pressedClass}>
            Any of these
          </ToggleGroupItem>
          <ToggleGroupItem value="all" className={pressedClass} disabled={allRefused}>
            All of these
          </ToggleGroupItem>
        </ToggleGroup>
      ) : null}
      {/* Wraps to the width the choices take rather than widening them. */}
      {dimension.shares ? <p className="w-0 min-w-full px-1 text-2xs text-faint">{dimension.shares.note}</p> : null}
      {groups.map((group) => (
        <div key={group.label || 'all'}>
          {group.label ? <p className="eyebrow px-1 pb-1 text-faint">{group.label}</p> : null}
          <ul className="grid grid-cols-1 gap-px">
            {group.items.map((option) => (
              <FacetRow
                key={option.value}
                option={option}
                share={shareOf(option)}
                longest={longest}
                included={included.includes(option.value)}
                excluded={excluded.includes(option.value)}
                refusal={included.includes(option.value) ? null : (dimension.unavailable?.(option.value) ?? refusalOf(option.value))}
                onIncludeStart={() => onPressStart(toggledIn(option.value))}
                onInclude={() => onChange(toggledIn(option.value))}
                onExcludeStart={() => onPressStart(toggledOut(option.value))}
                onExclude={() => onChange(toggledOut(option.value))}
                edit={dimension.edit}
              />
            ))}
          </ul>
        </div>
      ))}
      {groups.length ? null : <p className="px-1 py-2 text-xs text-dim">Nothing matches that.</p>}
    </>
  )
}

/** A choice's tick box: chosen, not, or chosen for only some of what it applies to. */
export function ChoiceBox({ state }: { state: 'on' | 'off' | 'some' }) {
  return (
    <span
      aria-hidden
      className={cn(
        'mt-0.5 flex size-4 shrink-0 items-center justify-center rounded-sm border',
        state === 'off' ? 'border-runner' : 'border-parchment bg-parchment text-parchment-ink',
      )}
    >
      {state === 'on' ? <Check className="size-3" /> : state === 'some' ? <Minus className="size-3" /> : null}
    </span>
  )
}

/** A row of choices: the choice itself, then any buttons beside it. A name that wraps keeps its box beside its first line. */
export const CHOICE_ROW = 'flex items-stretch rounded-md hover:bg-raised'
export const CHOICE = 'flex min-h-9 min-w-0 flex-1 items-start gap-2 px-1.5 py-2 text-left text-sm'
export const CHOICE_SIDE_BUTTON = 'flex w-9 shrink-0 items-start justify-center pt-2.5 text-faint hover:text-bone'

function FacetRow({
  option,
  share,
  longest,
  included,
  excluded,
  refusal,
  onIncludeStart,
  onInclude,
  onExcludeStart,
  onExclude,
  edit,
}: {
  option: SearchableOption
  /** How much of the lists counted takes it, beside its count. */
  share: number | null
  /** The largest share among the choices, which fills the bar. */
  longest: number
  included: boolean
  excluded: boolean
  /** Why it cannot be chosen; it stays readable, with the reason a tap away. */
  refusal: string | null
  onIncludeStart: () => void
  onInclude: () => void
  onExcludeStart: () => void
  onExclude: () => void
  edit?: FilterDimension['edit']
}) {
  const [explaining, setExplaining] = useState(false)
  const reasonId = useId()
  const choice = (
    <>
      <ChoiceBox state={included ? 'on' : 'off'} />
      {option.faction ? <FactionMark faction={option.faction} size="sm" /> : option.icon}
      <span className="relative min-w-0 flex-1">
        <span className={cn('block break-words', excluded && 'text-discarded line-through')}>{option.content ?? option.label}</span>
        {/* Drawn in the row's own padding, so a share makes no row taller. */}
        {share ? (
          <span aria-hidden className="absolute inset-x-0 -bottom-1 block h-0.5 bg-edge">
            <span className="block h-full bg-info" style={{ width: `${(share / longest) * 100}%` }} />
          </span>
        ) : null}
      </span>
      {option.detail ? <span className="readout mt-0.5 text-2xs text-faint">{option.detail}</span> : null}
      {share === null ? null : <span className="readout w-9 shrink-0 text-right text-xs leading-5 text-bone">{shareLabel(share)}</span>}
    </>
  )
  const rowClass = CHOICE
  return (
    <li className={CHOICE_ROW}>
      {refusal ? (
        // Its reason waits behind a tap, so a refused value never moves the rows below it; a screen reader hears it.
        <Tooltip open={explaining} onOpenChange={setExplaining}>
          <TooltipTrigger
            closeOnClick={false}
            render={
              <button
                type="button"
                aria-disabled="true"
                aria-pressed={false}
                aria-label={option.label}
                aria-describedby={reasonId}
                onClick={() => setExplaining(true)}
                className={cn(rowClass, 'cursor-not-allowed opacity-60')}
              />
            }
          >
            {choice}
            <span id={reasonId} className="sr-only">
              {refusal}
            </span>
          </TooltipTrigger>
          <TooltipContent side="bottom" className="max-w-60 text-xs">
            {refusal}
          </TooltipContent>
        </Tooltip>
      ) : (
        <button type="button" aria-pressed={included} onPointerDown={onIncludeStart} onClick={onInclude} className={rowClass}>
          {choice}
        </button>
      )}
      {edit?.offers(option.value) ? (
        <button
          type="button"
          aria-label={edit.label(option)}
          title={edit.label(option)}
          onClick={() => edit.onEdit(option.value)}
          className={CHOICE_SIDE_BUTTON}
        >
          <SlidersHorizontal className="size-3.5" aria-hidden />
        </button>
      ) : null}
      <button
        type="button"
        aria-pressed={excluded}
        aria-label={`Exclude ${option.label}`}
        onPointerDown={onExcludeStart}
        onClick={onExclude}
        className={cn('flex w-9 shrink-0 items-start justify-center pt-2.5', excluded ? 'text-discarded' : 'text-faint hover:text-bone')}
      >
        <Ban className="size-3.5" aria-hidden />
      </button>
    </li>
  )
}

function PeriodPill({ label, value, onChange }: { label: string; value: PeriodFilter; onChange: (next: PeriodFilter) => void }) {
  const chosen = periodLabel(value)
  return (
    <span className={cn('inline-flex', !chosen && 'max-sm:hidden')} data-filter="period">
      <Popover>
        <PopoverTrigger
          render={
            <button
              type="button"
              aria-label={chosen ? `${label}: ${chosen}` : label}
              className={cn(pillClass(Boolean(chosen)), chosen ? 'rounded-l-lg border-r-0' : 'rounded-lg')}
            />
          }
        >
          <span className={cn('shrink-0 whitespace-nowrap', chosen && 'text-dim')}>{label}</span>
          {chosen ? <span className="truncate">{chosen}</span> : <ChevronDown className="size-3.5 shrink-0" aria-hidden />}
        </PopoverTrigger>
        <PopoverContent align="start" className="w-64 max-w-[calc(100vw-1.5rem)]">
          <PeriodChoices label={label} value={value} onChange={onChange} />
        </PopoverContent>
      </Popover>
      {chosen ? (
        <button
          type="button"
          aria-label={`Clear ${label}`}
          onClick={() => onChange({})}
          className={cn(pillClass(true), 'rounded-r-lg px-1.5')}
        >
          <X className="size-3.5" aria-hidden />
        </button>
      ) : null}
    </span>
  )
}

function PeriodChoices({ label, value, onChange }: { label: string; value: PeriodFilter; onChange: (next: PeriodFilter) => void }) {
  return (
    <>
      <ul className="grid grid-cols-1 gap-px">
        {PERIODS.map((period) => (
          <li key={period}>
            <button
              type="button"
              aria-pressed={value.period === period}
              onClick={() => onChange(value.period === period ? {} : { period })}
              className="flex min-h-9 w-full items-center justify-between rounded-md px-1.5 text-left text-sm hover:bg-raised"
            >
              {PERIOD_LABEL[period]}
              {value.period === period ? <Check className="size-3.5 text-parchment" aria-hidden /> : null}
            </button>
          </li>
        ))}
      </ul>
      <div className="grid grid-cols-2 gap-2 border-t border-edge pt-2">
        <div>
          <Label className="eyebrow block">From</Label>
          <Input
            type="date"
            aria-label={`${label} from`}
            value={value.from ?? ''}
            onChange={(event) => onChange({ from: event.target.value || undefined, to: value.to })}
            className="mt-1 px-1.5"
          />
        </div>
        <div>
          <Label className="eyebrow block">To</Label>
          <Input
            type="date"
            aria-label={`${label} to`}
            value={value.to ?? ''}
            onChange={(event) => onChange({ from: value.from, to: event.target.value || undefined })}
            className="mt-1 px-1.5"
          />
        </div>
      </div>
    </>
  )
}
