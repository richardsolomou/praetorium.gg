import { groupBy } from '../../../../core/collections'
import { matchSearchText, queryWords } from '../../../../core/datasheetSearch'
import type { NonMatchedPlayKind } from '../../../../core/name'
import type { RosterPick } from '../../../../core/roster'

/** Legends and Crucible datasheets stay out of every new-unit offer until the picker's chip for them is on. */
export const shownKind = (kind: NonMatchedPlayKind | undefined, active: ReadonlySet<string>) => !kind || active.has(kind)

/**
 * A saved loadout as this roster would take it, its own unit first and any attached units after;
 * `points` is undefined while it is being priced.
 */
export type PickerLoadout = { id: string; name: string; picks: readonly [RosterPick, ...RosterPick[]]; points?: number | null }

export const isAttachedUnit = (loadout: Pick<PickerLoadout, 'picks'>) => loadout.picks.length > 1

export const loadoutNoun = (loadout: Pick<PickerLoadout, 'picks'> | null) =>
  loadout && isAttachedUnit(loadout) ? 'attached unit' : 'loadout'

/**
 * A book's units as the picker lists them, one row each, and the row each of a unit's entry IDs reads as (`listedAs`): a
 * favourite, a collection and a saved loadout can hold any of them.
 */
export function unitRows<U extends { id: string; listedAs?: string }>(units: readonly U[]) {
  const ids = groupBy(units, (unit) => unit.listedAs ?? unit.id)
  const listed = new Map([...ids].flatMap(([row, group]) => group.map((unit) => [unit.id, row] as const)))
  const rowOf = (entryId: string) => listed.get(entryId) ?? entryId
  return {
    rows: units.filter((unit) => !unit.listedAs),
    rowOf,
    /** Every entry ID of the unit one of them names. */
    idsOf: (entryId: string) => ids.get(rowOf(entryId))?.map((unit) => unit.id) ?? [entryId],
  }
}

type Options<U> = {
  /** The whole book, so a loadout found by its own name can still show its datasheet. */
  units: readonly U[]
  /** The book narrowed by the search, in its ranked order. */
  found: readonly U[]
  loadouts: readonly PickerLoadout[]
  query: string
  /** The picker's filters, asked with a loadout's own points and otherwise as of its datasheet. */
  keeps: (entryId: string, points: number | null | undefined) => boolean
  /** The row a datasheet's unit is listed as (`unitRows`), its own where omitted. */
  rowOf?: (entryId: string) => string
}

/**
 * What the picker lists: datasheets, each with the saved loadouts it holds.
 *
 * A loadout stands in for its datasheet, so a search or filter that keeps the datasheet keeps it
 * too, and a search for its own name brings its datasheet along. Loadouts with a datasheet the book
 * does not offer are returned apart, so the picker can say why rather than drop them.
 */
export function pickerRows<U extends { id: string; points: number | null }>({
  units,
  found,
  loadouts,
  query,
  keeps,
  rowOf = (entryId) => entryId,
}: Options<U>) {
  const searched = new Set(found.map((unit) => unit.id))
  const offered = new Set(units.map((unit) => unit.id))
  const words = queryWords(query)
  const listed = (loadout: PickerLoadout) =>
    (!query.trim() || searched.has(rowOf(loadout.picks[0].entryId)) || matchSearchText(words, loadout.name) !== null) &&
    keeps(loadout.picks[0].entryId, loadout.points)
  const kept = loadouts.filter(listed)
  const available = (loadout: PickerLoadout) => loadout.picks.every((pick) => offered.has(rowOf(pick.entryId)))
  const byUnit = groupBy(kept.filter(available), (loadout) => rowOf(loadout.picks[0].entryId))
  const unavailable = kept.filter((loadout) => !available(loadout))
  const shown = found.filter((unit) => byUnit.has(unit.id) || keeps(unit.id, unit.points))
  const shownIds = new Set(shown.map((unit) => unit.id))
  return {
    units: [...shown, ...units.filter((unit) => byUnit.has(unit.id) && !shownIds.has(unit.id))],
    loadouts: byUnit as ReadonlyMap<string, PickerLoadout[]>,
    unavailable,
  }
}

/** What the picker lists, counted: its datasheets, and the loadouts it lists apart. */
const listed = (rows: ReturnType<typeof pickerRows>) => rows.units.length + rows.unavailable.length

/**
 * What turning each filter that is off on would do to the picker's list, as `pickerRows` would list it beside the filters
 * already on, so a datasheet a loadout keeps counts too. A filter that hides counts what it leaves; one that shows more,
 * such as Legends, counts only what it brings.
 */
export function pickerFilterCounts<U extends { id: string; points: number | null }, F extends string>({
  filters,
  active,
  widens,
  keeps,
  ...options
}: Omit<Options<U>, 'keeps'> & {
  filters: readonly F[]
  active: ReadonlySet<F>
  widens: (filter: F) => boolean
  /** The picker's filters with these ones on. */
  keeps: (active: ReadonlySet<F>) => Options<U>['keeps']
}): Partial<Record<F, number>> {
  const now = listed(pickerRows({ ...options, keeps: keeps(active) }))
  return Object.fromEntries(
    filters
      .filter((filter) => !active.has(filter))
      .map((filter) => {
        const turnedOn = listed(pickerRows({ ...options, keeps: keeps(new Set([...active, filter])) }))
        return [filter, widens(filter) ? turnedOn - now : turnedOn]
      }),
  ) as Partial<Record<F, number>>
}
