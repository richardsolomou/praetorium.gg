import { useQuery } from '@tanstack/react-query'
import { EllipsisVertical, Heart, Plus, Trophy, type LucideIcon } from 'lucide-react'
import { Fragment, memo, useCallback, useId, useMemo, useState } from 'react'
import { Button } from '@/components/ui/button'
import { ScrollArea } from '@/components/ui/scroll-area'
import { Toggle } from '@/components/ui/toggle'
import { DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import type { FormatRuleId } from '../../../../core/battle'
import { enforces, formatRules } from '../../../../core/battle'
import type { UnitSummary } from '../../../../contracts/catalogue'
import type { NonMatchedPlayKind } from '../../../../core/name'
import type { RosterPick } from '../../../../core/roster'
import { SearchField } from '../../../components/SearchField'
import { METALS } from '../../profile/AchievementBadge'
import { ACCOUNT_FILTERS, type AccountFilter, FilterChip } from '../../../components/FilterChip'
import { DatasheetMatchReasons } from '../../../components/DatasheetMatchReasons'
import { HoverTooltip } from '../../../components/HoverTooltip'
import { useFavouriteDatasheets } from '../../../favouriteDatasheets'
import { searchDatasheetEntries } from '../../../../core/datasheetSearch'
import { collectionCountsAsQuery, collectionQuery, factionQuery, meQuery, topFinishUnitCountsQuery, unitsQuery } from '../../../queries'
import { usableDatasheets } from '../../../../core/collection'
import { shortName } from './factions'
import { GROUPS, shelvesOf } from '../../../unitGroups'
import { PickerSkeleton } from '../RosterPresentation'
import { Section } from './Section'
import { batchFits, canAddCopy, type LimitUnlocks, type ListedAs, nextCopyPoints, requestedUnit, unitLimitMessage } from './usePicks'
import { Problem } from '../../../components/Problem'
import { ConfirmDialog } from '../../../components/ConfirmDialog'
import { loadoutPicks } from '../../../../core/rosterCopies'
import type { priceQuery } from '../../../queries'
import { LoadoutNameDialog } from './LoadoutNameDialog'
import { LoadoutRow } from './LoadoutRow'
import { isAttachedUnit, loadoutNoun, type PickerLoadout, pickerFilterCounts, pickerRows, shownKind, unitRows } from './pickerRows'
import { useUnitLoadouts } from './useUnitLoadouts'
import { PointsChip, pointsOver } from './PointsChip'
import { DropdownMenuCheckboxItem, DropdownMenuItem, DropdownMenuLabel } from '../../../components/Menu'

type Props = {
  enabled: boolean
  catalogueId: string
  detachmentIds: readonly string[]
  /** Adds a datasheet, named for the notice that adding from Read switches to Edit. */
  onAdd: (entryId: string, name: string) => void
  onApplyLoadout: (picks: readonly RosterPick[], name: string) => void
  /** The roster's own price request for other units, so a saved loadout shows what it would cost here. */
  priceLoadouts: (picks: readonly RosterPick[]) => ReturnType<typeof priceQuery>
  onPreview: (entryId: string, name: string) => void
  inRoster: Record<string, number>
  limits: ReadonlyMap<string, number | null>
  limitUnlocks: LimitUnlocks
  listedAs: ListedAs
  room: number | null
  battleSize: number
  pointsBudget: number | null
  /** Which of the battle size's restrictions the roster has switched off. */
  waivedRules: readonly FormatRuleId[]
  onWaiveToggle: (rule: FormatRuleId) => void
  query: string
  onQueryChange: (query: string) => void
  active: ReadonlySet<PickerFilter>
  onFilterToggle: (filter: PickerFilter) => void
}

export type PickerFilter = 'fit' | 'limit' | AccountFilter | 'top-finishes' | NonMatchedPlayKind

const NO_UNITS_BESIDE_FILTERS = 'No unit matches this beside your search and other filters.'
const widens = (filter: PickerFilter) => filter === 'legends' || filter === 'crucible'

const FILTERS: { id: PickerFilter; label: string; hint: string; icon?: LucideIcon; empty?: string }[] = [
  { id: 'fit', label: 'Points fit', hint: 'Hide anything that would not fit in the points left' },
  { id: 'limit', label: 'Unit limit', hint: 'Hide anything the roster already holds as many of as it may' },
  ...ACCOUNT_FILTERS,
  {
    id: 'top-finishes',
    label: 'Top finishes',
    hint: 'Show only units many of this faction’s top tournament finishes take',
    icon: Trophy,
    empty: 'No unit is in enough of this faction’s top tournament finishes to mark yet.',
  },
  { id: 'legends', label: 'Legends', hint: 'Show Legends datasheets' },
  { id: 'crucible', label: 'Crucible', hint: 'Show Crucible datasheets' },
]

/**
 * The book, to pick from.
 *
 * Every row states what it costs before it is taken and how many of it the roster
 * already holds, because both are the questions being asked at this point. The
 * filters narrow by the reasons a datasheet is not a real option today: it does not
 * fit, you may not take another, or you do not own it. Legends and Crucible are the
 * exception, hidden until asked for, because most lists never want them.
 */
export const Picker = memo(function Picker({
  enabled,
  catalogueId,
  detachmentIds,
  onAdd,
  onApplyLoadout,
  priceLoadouts,
  onPreview,
  inRoster,
  limits,
  limitUnlocks,
  listedAs,
  room,
  battleSize,
  pointsBudget,
  waivedRules,
  onWaiveToggle,
  query,
  onQueryChange,
  active,
  onFilterToggle,
}: Props) {
  const unitsResult = useQuery({
    ...unitsQuery(catalogueId, battleSize, waivedRules, detachmentIds),
    enabled: enabled && Boolean(catalogueId),
  })
  // Collections and favourites belong to an account, so a visitor's picker has none to mark or filter by.
  const { data: me } = useQuery(meQuery())
  const signedIn = Boolean(me)
  const collectionResult = useQuery({ ...collectionQuery(), enabled: enabled && signedIn })
  const countsAsResult = useQuery({ ...collectionCountsAsQuery(), enabled: enabled && signedIn })
  const topFinishCounts = useQuery({ ...topFinishUnitCountsQuery(catalogueId), enabled: enabled && Boolean(catalogueId) }).data
  const { rows: listed, rowOf, idsOf } = useMemo(() => unitRows(unitsResult.data ?? []), [unitsResult.data])
  const found = useMemo(() => searchDatasheetEntries(listed, query, (unit) => unit.search), [listed, query])
  const owned = collectionResult.data
  const countsAs = countsAsResult.data
  const {
    favourites: saved,
    loading: favouritesLoading,
    toggleFavourite,
    pending: favouriting,
  } = useFavouriteDatasheets(enabled && signedIn)
  // A favourite, an owned datasheet and a top finish count can each name a unit by any of its entry IDs, so each reads as its row's.
  const favourites = useMemo(() => new Set([...saved].map(rowOf)), [saved, rowOf])
  const favouriteRow = useCallback(
    (entryId: string) => {
      const marked = idsOf(entryId).filter((id) => saved.has(id))
      for (const id of marked.length ? marked : [entryId]) toggleFavourite(id)
    },
    [idsOf, saved, toggleFavourite],
  )
  const topFinishes = useMemo(() => {
    if (!topFinishCounts) return topFinishCounts
    const counted: Record<string, number> = {}
    for (const [id, count] of Object.entries(topFinishCounts.units)) counted[rowOf(id)] = (counted[rowOf(id)] ?? 0) + count
    return { ...topFinishCounts, units: counted }
  }, [topFinishCounts, rowOf])

  const { loadouts: savedLoadouts, rename, remove } = useUnitLoadouts(enabled && signedIn)
  const [renaming, setRenaming] = useState<PickerLoadout | null>(null)
  const [deleting, setDeleting] = useState<PickerLoadout | null>(null)
  const offered = useMemo(() => new Set((unitsResult.data ?? []).map((unit) => unit.id)), [unitsResult.data])
  const datasheetNames = useMemo(() => new Map((unitsResult.data ?? []).map((unit) => [unit.id, unit.name])), [unitsResult.data])
  const nonMatchedPlay = useMemo(
    () => new Map((unitsResult.data ?? []).flatMap((unit) => (unit.nonMatchedPlay ? [[unit.id, unit.nonMatchedPlay] as const] : []))),
    [unitsResult.data],
  )
  const fits = (picks: readonly RosterPick[]) => batchFits(picks, inRoster, limits, [], listedAs)
  const applicable = useMemo(
    () =>
      (savedLoadouts.data ?? []).flatMap((loadout) => {
        const [pick, ...joined] = loadoutPicks(loadout, catalogueId) ?? []
        return pick ? [{ id: loadout.id, name: loadout.name, picks: [pick, ...joined] as const }] : []
      }),
    [savedLoadouts.data, catalogueId],
  )
  const priceable = useMemo(
    () => applicable.filter((loadout) => loadout.picks.every((pick) => offered.has(pick.entryId))),
    [applicable, offered],
  )
  // Priced as separate units, so one loadout's attachments cannot be checked against another's.
  const pricedPicks = useMemo(
    () => priceable.flatMap((loadout) => loadout.picks.map(({ attachedTo: _attachedTo, ...pick }) => pick)),
    [priceable],
  )
  const loadoutPrices = useQuery({ ...priceLoadouts(pricedPicks), enabled: enabled && priceable.length > 0 })
  const loadouts = useMemo<PickerLoadout[]>(() => {
    const units = loadoutPrices.data?.units
    let next = 0
    const points = new Map(
      priceable.map((loadout) => {
        const keys = loadout.picks.map(() => next++)
        const prices = keys.map((key) => units?.find((unit) => unit.key === key)?.points)
        return [loadout, prices.some((price) => price == null) ? undefined : prices.reduce((sum: number, price) => sum + (price ?? 0), 0)]
      }),
    )
    return applicable.map((loadout) => ({
      ...loadout,
      points: !points.has(loadout) || loadoutPrices.isError ? null : loadoutPrices.data ? (points.get(loadout) ?? null) : undefined,
    }))
  }, [applicable, priceable, loadoutPrices.data, loadoutPrices.isError])

  const collection = useMemo(() => new Set([...usableDatasheets(owned ?? [], countsAs ?? {})].map(rowOf)), [owned, countsAs, rowOf])
  const marksTopFinishes = useMemo(() => listed.some((unit) => commonInTopFinishes(topFinishes, unit.id)), [listed, topFinishes])
  const keepsUnder = useCallback(
    (on: ReadonlySet<PickerFilter>) => (entryId: string, points: number | null | undefined) => {
      if (!shownKind(nonMatchedPlay.get(entryId), on)) return false
      if (on.has('fit') && room !== null && points != null && points > room) return false
      if (on.has('limit') && limits.has(entryId) && !canAddCopy(entryId, inRoster[entryId] ?? 0, limits)) return false
      if (on.has('owned') && collection.size && !collection.has(rowOf(entryId))) return false
      if (on.has('favourite') && favourites.size && !favourites.has(rowOf(entryId))) return false
      if (on.has('top-finishes') && marksTopFinishes && !commonInTopFinishes(topFinishes, rowOf(entryId))) return false
      return true
    },
    [room, inRoster, collection, favourites, limits, nonMatchedPlay, rowOf, topFinishes, marksTopFinishes],
  )
  const rows = useMemo(
    () => pickerRows({ units: listed, found, loadouts, query, keeps: keepsUnder(active), rowOf }),
    [listed, found, loadouts, query, active, keepsUnder, rowOf],
  )
  // Counted only once the book and the account's own lists have loaded, so nothing still loading reads as none.
  const settled =
    unitsResult.isSuccess &&
    !(signedIn && (collectionResult.isPending || countsAsResult.isPending || favouritesLoading || savedLoadouts.isPending))
  const filterCounts = useMemo(
    () =>
      settled
        ? pickerFilterCounts({
            units: listed,
            found,
            loadouts,
            query,
            filters: FILTERS.map((filter) => filter.id),
            active,
            widens,
            keeps: keepsUnder,
            rowOf,
          })
        : undefined,
    [settled, listed, found, loadouts, query, active, keepsUnder, rowOf],
  )
  const shown = rows.units
  const { data: faction } = useQuery({ ...factionQuery(catalogueId), enabled: Boolean(catalogueId) })
  const rules = formatRules(battleSize, pointsBudget, faction?.battleSizes)
  const waived = rules.filter((rule) => !enforces(waivedRules, rule.id))
  const alliedFactions = useMemo(() => [...new Set(shown.flatMap((unit) => (unit.alliedFaction ? [unit.alliedFaction] : [])))], [shown])
  const sections = [
    ...GROUPS.map((group) => ({ ...group, alliedFaction: null })),
    ...alliedFactions.map((alliedFaction) => ({ id: `allied-${alliedFaction}`, plural: shortName(alliedFaction), alliedFaction })),
  ]

  return (
    <div data-onboarding="roster-picker" className="flex h-full flex-col">
      <div className="space-y-2 border-b border-edge p-2.5">
        <div className="flex items-center gap-1.5">
          <SearchField
            onboarding="picker-search"
            value={query}
            onChange={onQueryChange}
            placeholder="Search units, keywords, abilities…"
            label="Add a unit"
            clearLabel="Empty the picker filter"
            maxLength={80}
            className="min-w-0 flex-1"
            inputClassName="h-9"
          />
          {/*
           * The restrictions the battle size imposes, switched off over the book they
           * act on: unchecking one is what puts the datasheets it was hiding back in
           * this list. What a list has switched off is said again under the roster,
           * where the errors it is no longer being told about would have been.
           */}
          <DropdownMenu>
            <DropdownMenuTrigger
              render={
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label={waived.length ? `Format restrictions, ${waived.length} switched off` : 'Format restrictions'}
                  data-onboarding="picker-format-restrictions"
                  className="relative shrink-0 text-faint hover:text-bone"
                />
              }
            >
              <EllipsisVertical />
              {waived.length ? <span aria-hidden className="absolute top-0.5 right-0.5 size-1.5 rounded-full bg-discarded" /> : null}
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="max-w-[min(20rem,calc(100vw-2rem))] min-w-64">
              <DropdownMenuGroup>
                <DropdownMenuLabel>Format restrictions</DropdownMenuLabel>
                {rules.length ? (
                  rules.map((rule) => (
                    <DropdownMenuCheckboxItem
                      key={rule.id}
                      className="items-start"
                      checked={enforces(waivedRules, rule.id)}
                      onCheckedChange={() => onWaiveToggle(rule.id)}
                    >
                      <span className="min-w-0">
                        <span className="block">{rule.label}</span>
                        <span className="mt-0.5 block text-2xs leading-tight text-wrap text-dim">{rule.hint}</span>
                      </span>
                    </DropdownMenuCheckboxItem>
                  ))
                ) : (
                  <DropdownMenuItem disabled>This battle size adds no restrictions.</DropdownMenuItem>
                )}
              </DropdownMenuGroup>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
        {/* One row that scrolls sideways when the pane is too narrow, so the filters never push the list down. */}
        <div className="no-scrollbar flex items-center gap-1 overflow-x-auto">
          {FILTERS.filter((filter) => signedIn || !ACCOUNT_FILTERS.some(({ id }) => id === filter.id)).map((filter) => (
            <FilterChip
              key={filter.id}
              label={filter.label}
              hint={filter.hint}
              icon={filter.icon}
              pressed={active.has(filter.id)}
              onToggle={() => onFilterToggle(filter.id)}
              unavailable={
                (filter.id === 'owned' && (!enabled || !collection.size)) ||
                (filter.id === 'favourite' && (!enabled || !favourites.size)) ||
                (filter.id === 'top-finishes' && !marksTopFinishes)
                  ? filter.empty
                  : filterCounts?.[filter.id] === 0
                    ? NO_UNITS_BESIDE_FILTERS
                    : undefined
              }
            />
          ))}
        </div>
      </div>
      {/* Its padding is named as `--gutter`, so on a phone the shelves' rules run to the drawer's edges, their text on the padding. */}
      <ScrollArea className="min-h-0 flex-1 [--gutter:--spacing(2.5)] [&_[data-slot=scroll-area-viewport]]:px-(--gutter)">
        {unitsResult.isPending || (signedIn && (collectionResult.isPending || favouritesLoading)) ? (
          <div aria-busy aria-label="Loading units">
            <PickerSkeleton />
          </div>
        ) : unitsResult.isError ? (
          <Problem className="py-3 text-xs">The book could not be loaded.</Problem>
        ) : shown.length || rows.unavailable.length ? (
          <>
            {savedLoadouts.isError ? <Problem className="py-2 text-xs">Your saved loadouts could not be loaded.</Problem> : null}
            {sections.map(({ id, plural, alliedFaction }) => {
              const group = shown
                .filter((unit) => (alliedFaction ? unit.alliedFaction === alliedFaction : !unit.allied && unit.group === id))
                .toSorted((left, right) => Number(favourites.has(right.id)) - Number(favourites.has(left.id)))
              const attached = group.flatMap((unit) => rows.loadouts.get(unit.id)?.filter(isAttachedUnit) ?? [])
              const shelves = alliedFaction ? shelvesOf(group, (unit) => unit.group) : []
              return group.length ? (
                <Fragment key={id}>
                  {alliedFaction === alliedFactions[0] ? <h2 className="rubric pt-1.5">Allied units</h2> : null}
                  <Section title={plural} count={group.length + attached.length} defaultOpen={!alliedFaction}>
                    {(shelves.length > 1 ? shelves : [{ id, plural: null, units: group }]).map((shelf) => (
                      <Fragment key={shelf.id}>
                        {shelf.plural ? <p className="eyebrow pt-1">{shelf.plural}</p> : null}
                        {shelf.units.map((unit) => {
                          const held = inRoster[unit.id] ?? 0
                          const full = !canAddCopy(unit.id, held, limits)
                          return (
                            <Fragment key={unit.id}>
                              <PickerRow
                                unit={unit}
                                limit={limits.has(unit.id) ? limits.get(unit.id)! : unit.limit}
                                unavailableReason={limits.get(unit.id) === 0 ? unitLimitMessage(unit.id, held, limits, limitUnlocks) : null}
                                held={held}
                                topFinishes={commonInTopFinishes(topFinishes, unit.id)}
                                full={full}
                                over={pointsOver(nextCopyPoints(unit, held), room)}
                                favourite={favourites.has(unit.id)}
                                favouritePending={favouriting.isPending && rowOf(favouriting.variables?.entryId ?? '') === unit.id}
                                query={query}
                                onPreview={onPreview}
                                onFavourite={signedIn ? favouriteRow : undefined}
                                onAdd={onAdd}
                              />
                              {rows.loadouts
                                .get(unit.id)
                                ?.filter((loadout) => !isAttachedUnit(loadout))
                                .map((loadout) => (
                                  <LoadoutRow
                                    key={loadout.id}
                                    loadout={loadout}
                                    datasheet={unit.name}
                                    addable={!full}
                                    over={pointsOver(loadout.points, room)}
                                    unavailableReason={null}
                                    onPreview={onPreview}
                                    onApply={onApplyLoadout}
                                    onRename={setRenaming}
                                    onDelete={setDeleting}
                                  />
                                ))}
                            </Fragment>
                          )
                        })}
                      </Fragment>
                    ))}
                    {attached.map((loadout) => (
                      <LoadoutRow
                        key={loadout.id}
                        loadout={loadout}
                        datasheet={datasheetNames.get(loadout.picks[0].entryId) ?? null}
                        members={loadout.picks.map((pick) => datasheetNames.get(pick.entryId) ?? pick.entryId)}
                        addable={fits(loadout.picks)}
                        over={pointsOver(loadout.points, room)}
                        unavailableReason={null}
                        onPreview={onPreview}
                        onApply={onApplyLoadout}
                        onRename={setRenaming}
                        onDelete={setDeleting}
                      />
                    ))}
                  </Section>
                </Fragment>
              ) : null
            })}
            {rows.unavailable.length ? (
              <Section title="Unavailable loadouts" count={rows.unavailable.length}>
                {rows.unavailable.map((loadout) => {
                  const { entryId } = loadout.picks.find((pick) => !offered.has(pick.entryId)) ?? loadout.picks[0]
                  const outcome = requestedUnit(entryId, inRoster[entryId] ?? 0, limits, limitUnlocks)
                  return (
                    <LoadoutRow
                      key={loadout.id}
                      loadout={loadout}
                      datasheet={null}
                      addable={false}
                      unavailableReason={outcome.kind === 'refused' ? outcome.message : null}
                      onPreview={onPreview}
                      onApply={onApplyLoadout}
                      onRename={setRenaming}
                      onDelete={setDeleting}
                    />
                  )
                })}
              </Section>
            ) : null}
          </>
        ) : (
          <p className="py-3 text-xs text-faint">
            {found?.length || loadouts.length ? 'Everything is filtered out.' : query ? 'No matching units.' : 'No units available.'}
          </p>
        )}
      </ScrollArea>
      {renaming ? (
        <LoadoutNameDialog
          title={`Rename ${loadoutNoun(renaming)}`}
          initialName={renaming.name}
          submit="Rename"
          pendingLabel="Renaming…"
          accepts={(name) => name !== renaming.name}
          pending={rename.isPending}
          error={rename.error}
          onSubmit={(name) => rename.mutate({ id: renaming.id, name }, { onSuccess: () => setRenaming(null) })}
          onClose={() => {
            rename.reset()
            setRenaming(null)
          }}
        />
      ) : null}
      <ConfirmDialog
        open={deleting !== null}
        title={`Delete saved ${loadoutNoun(deleting)}?`}
        description={`${deleting?.name ?? `This ${loadoutNoun(deleting)}`} leaves your saved loadouts. Rosters that already use it keep their units.`}
        cancel={`Keep ${loadoutNoun(deleting)}`}
        confirm={`Delete ${loadoutNoun(deleting)}`}
        pendingLabel="Deleting…"
        destructive
        pending={remove.isPending}
        error={remove.error}
        onClose={() => {
          remove.reset()
          setDeleting(null)
        }}
        onConfirm={() => deleting && remove.mutate(deleting.id, { onSuccess: () => setDeleting(null) })}
      />
    </div>
  )
})

/**
 * A unit at least a quarter of the faction's top finishes take, marked so the common choices stand out: bronze from a
 * quarter, silver from half, gold from three quarters.
 */
function commonInTopFinishes(counts: { lists: number; units: Record<string, number> } | null | undefined, entryId: string) {
  const lists = counts?.units[entryId] ?? 0
  if (!counts || !lists || lists * 4 < counts.lists) return null
  const metal: 'bronze' | 'silver' | 'gold' = lists * 4 >= counts.lists * 3 ? 'gold' : lists * 2 >= counts.lists ? 'silver' : 'bronze'
  return { lists, of: counts.lists, metal }
}

type PickerRowProps = {
  unit: UnitSummary
  /** The roster's own limit where it has one, which can differ from the book's. */
  limit: number | null
  held: number
  /** How many of the faction's top tournament finishes field it, out of how many, when enough do to mark it. */
  topFinishes: { lists: number; of: number; metal: 'bronze' | 'silver' | 'gold' } | null
  full: boolean
  /** Points beyond the list's room, marked on the price alone so the row keeps its height; never blocks the add. */
  over: number | null
  favourite: boolean
  favouritePending: boolean
  query: string
  unavailableReason: string | null
  onPreview: (entryId: string, name: string) => void
  onFavourite?: (entryId: string) => void
  /** Adds a datasheet, named for the notice that adding from Read switches to Edit. */
  onAdd: (entryId: string, name: string) => void
}

const PickerRow = memo(function PickerRow({
  unit,
  limit,
  held,
  topFinishes,
  full,
  over,
  favourite,
  favouritePending,
  query,
  unavailableReason,
  onPreview,
  onFavourite,
  onAdd,
}: PickerRowProps) {
  const limitId = useId()
  return (
    <div
      data-picker-unit={unit.name}
      className="phone-bleed relative flex min-h-[3.1rem] flex-wrap items-center gap-1.5 border-b border-edge bleed-px-2.5 py-1.5 hover:bg-raised [contain:layout_style] [contain-intrinsic-size:auto_3.25rem] [content-visibility:auto]"
    >
      {/* The row's minimum height fits the name and its roster count, so adding a unit's first copy, or removing its last, moves no row under the pointer. */}
      {/* Only the name is the button's text, so its name holds what it shows; its hit area covers the whole row, under the row's own controls. */}
      <div className="min-w-12 flex-1">
        <button
          type="button"
          className="block text-left text-sm leading-tight font-semibold wrap-break-word after:absolute after:inset-0 hover:text-info"
          aria-label={`View ${unit.name} datasheet`}
          onClick={() => onPreview(unit.id, unit.name)}
        >
          {unit.name}
        </button>
        <DatasheetMatchReasons query={query} reasons={unit.matchReasons} fuzzy={unit.fuzzy} />
        {unavailableReason ? (
          <span id={limitId} className="mt-1 block text-2xs font-normal normal-case text-discarded">
            {unavailableReason}
          </span>
        ) : null}
        {held ? (
          <span id={unavailableReason ? undefined : limitId} className={`readout block text-2xs ${full ? 'text-discarded' : 'text-faint'}`}>
            {held}
            {limit === null ? '' : `/${limit}`} in roster
          </span>
        ) : null}
      </div>
      <span className="pointer-events-none relative ml-auto flex max-w-full shrink-0 flex-wrap items-center justify-end gap-1.5 *:pointer-events-auto">
        {topFinishes ? (
          <HoverTooltip
            title={`In ${topFinishes.lists} of ${topFinishes.of} top finishes`}
            body="Lists that went undefeated or lost one game at Warhammer 40,000 tournaments of 16 or more players outside Praetorium, from Listhammer, 40k Stats, and Mini Headquarters."
            label={`${unit.name} is in ${topFinishes.lists} of ${topFinishes.of} top tournament finishes`}
            className="size-6 shrink-0 no-underline"
          >
            <Trophy className="size-3.5" style={{ color: METALS[topFinishes.metal][1] }} />
          </HoverTooltip>
        ) : null}
        {onFavourite ? (
          <Toggle
            variant="default"
            size="sm"
            aria-label={`${favourite ? 'Remove' : 'Add'} ${unit.name} ${favourite ? 'from' : 'to'} favourite datasheets`}
            pressed={favourite}
            disabled={favouritePending}
            onPressedChange={() => onFavourite(unit.id)}
            className="size-6 shrink-0 p-0 aria-pressed:bg-transparent hover:bg-transparent"
          >
            <Heart className={`size-3.5 ${favourite ? 'fill-rust text-rust' : 'text-faint hover:text-dim'}`} />
          </Toggle>
        ) : null}
        <PointsChip points={nextCopyPoints(unit, held)} over={over} />
        <Button
          data-onboarding="picker-add"
          variant="outline"
          size="icon-sm"
          className="shrink-0"
          aria-label={`Add ${unit.name}`}
          title="Add to roster"
          disabled={full}
          aria-describedby={full && (unavailableReason || held) ? limitId : undefined}
          onClick={() => onAdd(unit.id, unit.name)}
        >
          <Plus className="size-3.5" />
        </Button>
      </span>
    </div>
  )
})
