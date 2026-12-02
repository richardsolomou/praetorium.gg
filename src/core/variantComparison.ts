import { matchUnits } from './rosterDifferences'
import { canonicalJson, compareText } from './text'
import { UNIT_GROUPS, type UnitGroup } from './unitGroups'

export type WargearCount = { name: string; count: number }

/** One unit a list fields, named as a player reads it. */
export type ComparedUnit = {
  models: number
  points: number
  wargear: WargearCount[]
  warlord: boolean
  enhancement: string | null
  /** The datasheet it joins as a leader, and the one it starts the battle in. */
  joins: string | null
  rides: string | null
}

/** A unit and the datasheet it is a unit of, keyed so an allied datasheet stays apart from the primary force's. */
export type ComparedPick = ComparedUnit & { datasheet: string; name: string; group: UnitGroup }

/** One datasheet across a variant group: what each list, by position, fields of it. */
export type ComparisonRow = { datasheet: string; name: string; group: UnitGroup; cells: ComparedUnit[][] }

type Change<T> = { from: T; to: T } | null
const change = <T>(from: T, to: T): Change<T> => (from === to ? null : { from, to })

/** What changed between two units of one datasheet. */
export type LoadoutChange = {
  models: Change<number>
  /** Wargear the later unit carries more and fewer of. */
  gained: WargearCount[]
  lost: WargearCount[]
  warlord: Change<boolean>
  enhancement: Change<string | null>
  joins: Change<string | null>
  rides: Change<string | null>
}

/** How one list's units of a datasheet differ from the reference list's: units it has more or fewer of, and changed loadouts. */
export type CellDifference = { more: number; fewer: number; loadouts: LoadoutChange[] }

/** The rows of a whole variant group, shelved as the editor shelves units and named within a shelf; each list's units in key order. */
export function comparisonRows(lists: readonly (readonly ComparedPick[])[]): ComparisonRow[] {
  const rows = new Map<string, ComparisonRow>()
  lists.forEach((units, column) => {
    for (const { datasheet, name, group, ...unit } of units) {
      let row = rows.get(datasheet)
      if (!row) rows.set(datasheet, (row = { datasheet, name, group, cells: lists.map(() => []) }))
      row.cells[column]!.push(unit)
    }
  })
  for (const row of rows.values())
    for (const cell of row.cells) cell.sort((left, right) => compareText(loadoutKey(left), loadoutKey(right)))
  return [...rows.values()].sort(
    (left, right) => UNIT_GROUPS.indexOf(left.group) - UNIT_GROUPS.indexOf(right.group) || compareText(left.name, right.name),
  )
}

function wargearDelta(from: readonly WargearCount[], to: readonly WargearCount[]) {
  const counts = new Map<string, number>()
  for (const piece of to) counts.set(piece.name, (counts.get(piece.name) ?? 0) + piece.count)
  for (const piece of from) counts.set(piece.name, (counts.get(piece.name) ?? 0) - piece.count)
  const pieces = [...counts].toSorted(([left], [right]) => compareText(left, right))
  return {
    gained: pieces.flatMap(([name, count]) => (count > 0 ? [{ name, count }] : [])),
    lost: pieces.flatMap(([name, count]) => (count < 0 ? [{ name, count: -count }] : [])),
  }
}

export function loadoutChange(from: ComparedUnit, to: ComparedUnit): LoadoutChange {
  return {
    models: change(from.models, to.models),
    ...wargearDelta(from.wargear, to.wargear),
    warlord: change(from.warlord, to.warlord),
    enhancement: change(from.enhancement, to.enhancement),
    joins: change(from.joins, to.joins),
    rides: change(from.rides, to.rides),
  }
}

/**
 * A unit's loadout as the player reads it, so two units the player cannot tell apart are the same unit, however their
 * saved choices are written: a squad resized and set back saves its size where the other leaves the default.
 */
const loadoutKey = ({ points: _points, wargear, ...unit }: ComparedUnit) =>
  canonicalJson({ ...unit, wargear: wargear.toSorted((left, right) => compareText(left.name, right.name)) })

/** How `cell` differs from `reference`, matching units the way `rosterDifferences` does, by their loadouts as named. */
export function cellDifference(cell: readonly ComparedUnit[], reference: readonly ComparedUnit[]): CellDifference {
  const matched = matchUnits(reference, cell, loadoutKey)
  return {
    more: matched.added.length,
    fewer: matched.removed.length,
    loadouts: matched.changed.map(([from, to]) => loadoutChange(from, to)),
  }
}

export const sameCell = (difference: CellDifference) => !difference.more && !difference.fewer && !difference.loadouts.length

/** Whether some list fields this datasheet differently from the first, which is so only when some pair of lists differs. */
export const rowDiffers = (row: ComparisonRow) => row.cells.some((cell) => !sameCell(cellDifference(cell, row.cells[0]!)))
