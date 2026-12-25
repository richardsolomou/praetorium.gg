import { uniqueBy } from './collections'
import { unmatchedUnits } from './rosterDifferences'
import { canonicalJson, compareText } from './text'
import { UNIT_GROUPS, type UnitGroup } from './unitGroups'
import type { Wargear } from './wargearNames'

export type ComparedUnit = {
  models: number
  points: number
  wargear: Wargear[]
  warlord: boolean
  enhancement: string | null
  /** The upgrades its card lists beside its wargear, such as a detachment's. */
  upgrades: string[]
  /** The datasheet it joins as a leader, and the one it starts the battle in. */
  joins: string | null
  rides: string | null
  /** Where the list holds it, which is not part of its loadout. */
  position: number
}

/** `datasheet` is keyed so an allied datasheet stays apart from the primary force's. */
export type ComparedPick = ComparedUnit & { datasheet: string; name: string; group: UnitGroup }

export type ComparedDatasheet = { datasheet: string; name: string; group: UnitGroup }

/** Null when the current data cannot build every unit in it. */
export type ComparedList = Readonly<Record<string, readonly ComparedUnit[]>> | null

type Change<T> = { from: T; to: T } | null
const change = <T>(from: T, to: T): Change<T> => (from === to ? null : { from, to })

export type LoadoutChange = {
  models: Change<number>
  /** Of the later unit, against the earlier. */
  gained: Wargear[]
  lost: Wargear[]
  warlord: Change<boolean>
  enhancement: Change<string | null>
  upgrades: { gained: string[]; lost: string[] }
  joins: Change<string | null>
  rides: Change<string | null>
}

/** In loadout order. */
export function unitsByDatasheet(picks: readonly ComparedPick[]): Record<string, ComparedUnit[]> {
  const units: Record<string, ComparedUnit[]> = {}
  for (const { datasheet, name: _name, group: _group, ...unit } of picks) (units[datasheet] ??= []).push(unit)
  for (const list of Object.values(units)) list.sort((left, right) => compareText(loadoutKey(left), loadoutKey(right)))
  return units
}

/** Shelved as the editor shelves units, and named within a shelf. */
export function comparedDatasheets(lists: readonly (readonly ComparedDatasheet[])[]): ComparedDatasheet[] {
  return uniqueBy(lists.flat(), (pick) => pick.datasheet)
    .map(({ datasheet, name, group }) => ({ datasheet, name, group }))
    .sort((left, right) => UNIT_GROUPS.indexOf(left.group) - UNIT_GROUPS.indexOf(right.group) || compareText(left.name, right.name))
}

/** None when the list fields none, or cannot be built and so is not compared. */
export const unitsOn = (list: ComparedList, datasheet: string) => list?.[datasheet] ?? []

/**
 * At most `cap`, in the group's order: always the base, which every list's changes are read from, the open list and the one
 * it is compared with, then the rest.
 */
export function comparedMembers(group: readonly string[], open: string, against: string | undefined, cap: number) {
  const kept = new Set([group[0], open, against].filter((id): id is string => id !== undefined && group.includes(id)))
  for (const id of group) if (kept.size < cap) kept.add(id)
  return group.filter((id) => kept.has(id))
}

function wargearDelta(from: readonly Wargear[], to: readonly Wargear[]) {
  const counts = new Map<string, number>()
  for (const piece of to) counts.set(piece.name, (counts.get(piece.name) ?? 0) + piece.count)
  for (const piece of from) counts.set(piece.name, (counts.get(piece.name) ?? 0) - piece.count)
  const pieces = [...counts].toSorted(([left], [right]) => compareText(left, right))
  return {
    gained: pieces.flatMap(([name, count]) => (count > 0 ? [{ name, count }] : [])),
    lost: pieces.flatMap(([name, count]) => (count < 0 ? [{ name, count: -count }] : [])),
  }
}

function loadoutChange(from: ComparedUnit, to: ComparedUnit): LoadoutChange {
  return {
    models: change(from.models, to.models),
    ...wargearDelta(from.wargear, to.wargear),
    warlord: change(from.warlord, to.warlord),
    enhancement: change(from.enhancement, to.enhancement),
    upgrades: {
      gained: to.upgrades.filter((name) => !from.upgrades.includes(name)),
      lost: from.upgrades.filter((name) => !to.upgrades.includes(name)),
    },
    joins: change(from.joins, to.joins),
    rides: change(from.rides, to.rides),
  }
}

/**
 * As the player reads it, so units that look alike match however their choices are saved: a squad resized and set back
 * saves its size where the other leaves the default.
 */
const loadoutKey = ({ points: _points, position: _position, wargear, upgrades, ...unit }: ComparedUnit) =>
  canonicalJson({
    ...unit,
    wargear: wargear.toSorted((left, right) => compareText(left.name, right.name)),
    upgrades: upgrades.toSorted(compareText),
  })

/** A weapon swapped counts for more than a resize, so a resized squad pairs with its own kind. */
const distance = (loadout: LoadoutChange) =>
  2 * new Set([...loadout.gained, ...loadout.lost].map((piece) => piece.name)).size +
  [loadout.models, loadout.warlord, loadout.enhancement, loadout.joins, loadout.rides].filter(Boolean).length +
  loadout.upgrades.gained.length +
  loadout.upgrades.lost.length

/** Closest first, each unit once, the earlier units first among equals. */
function closestPairs(before: readonly ComparedUnit[], after: readonly ComparedUnit[]) {
  const candidates = before
    .flatMap((from) =>
      after.map((to) => {
        const loadout = loadoutChange(from, to)
        return { from, to, change: loadout, distance: distance(loadout) }
      }),
    )
    .sort((left, right) => left.distance - right.distance)
  const paired = { from: new Set<ComparedUnit>(), to: new Set<ComparedUnit>() }
  const pairs: { from: ComparedUnit; to: ComparedUnit; change: LoadoutChange }[] = []
  for (const { from, to, change: loadout } of candidates) {
    if (paired.from.has(from) || paired.to.has(to)) continue
    paired.from.add(from)
    paired.to.add(to)
    pairs.push({ from, to, change: loadout })
  }
  return pairs
}

export type UnitMark =
  | { unit: ComparedUnit; mark: 'same' | 'added' }
  | { unit: ComparedUnit; mark: 'changed'; from: ComparedUnit; change: LoadoutChange }

export type CellComparison = { units: UnitMark[]; removed: ComparedUnit[] }

/**
 * Units whose loadouts match as named are the same, the closest of the rest pair up as changed, and those left are added or
 * removed, as in `rosterDifferences`.
 */
export function compareCell(cell: readonly ComparedUnit[], reference: readonly ComparedUnit[]): CellComparison {
  const { removed: before, added: after } = unmatchedUnits(reference, cell, loadoutKey)
  const pairs = closestPairs(before, after)
  return {
    units: cell.map((unit): UnitMark => {
      const pair = pairs.find((candidate) => candidate.to === unit)
      if (pair) return { unit, mark: 'changed', from: pair.from, change: pair.change }
      return { unit, mark: after.includes(unit) ? 'added' : 'same' }
    }),
    removed: before.filter((unit) => !pairs.some((pair) => pair.from === unit)),
  }
}
