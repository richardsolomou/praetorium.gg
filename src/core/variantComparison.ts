import { matchUnits } from './rosterDifferences'
import { canonicalJson, compareText } from './text'
import { UNIT_GROUPS, type UnitGroup } from './unitGroups'
import type { Wargear } from './wargear'

/** One unit a list fields, named as a player reads it. */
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
  /** Where the list holds it, which is not part of its loadout: its position, and the unit it joins and how. */
  place: { position: number; attachedTo: number | null; attaches: 'leader' | 'support' | null }
}

/** A unit and the datasheet it is a unit of, keyed so an allied datasheet stays apart from the primary force's. */
export type ComparedPick = ComparedUnit & { datasheet: string; name: string; group: UnitGroup }

/** A datasheet some list of a group fields, named and shelved as the editor shelves it. */
export type ComparedDatasheet = { datasheet: string; name: string; group: UnitGroup }

/** A list's units keyed by datasheet, or null when the current data cannot build every unit in it. */
export type ComparedList = Readonly<Record<string, readonly ComparedUnit[]>> | null

type Change<T> = { from: T; to: T } | null
const change = <T>(from: T, to: T): Change<T> => (from === to ? null : { from, to })

/** What changed between two units of one datasheet. */
export type LoadoutChange = {
  models: Change<number>
  /** Wargear the later unit carries more and fewer of. */
  gained: Wargear[]
  lost: Wargear[]
  warlord: Change<boolean>
  enhancement: Change<string | null>
  upgrades: { gained: string[]; lost: string[] }
  joins: Change<string | null>
  rides: Change<string | null>
}

/** A list's units keyed by datasheet, each datasheet's units in loadout order. */
export function unitsByDatasheet(picks: readonly ComparedPick[]): Record<string, ComparedUnit[]> {
  const units: Record<string, ComparedUnit[]> = {}
  for (const { datasheet, name: _name, group: _group, ...unit } of picks) (units[datasheet] ??= []).push(unit)
  for (const list of Object.values(units)) list.sort((left, right) => compareText(loadoutKey(left), loadoutKey(right)))
  return units
}

/** Every datasheet the lists field, shelved as the editor shelves units and named within a shelf. */
export function comparedDatasheets(lists: readonly (readonly ComparedPick[])[]): ComparedDatasheet[] {
  const named = new Map<string, ComparedDatasheet>()
  for (const picks of lists)
    for (const { datasheet, name, group } of picks) if (!named.has(datasheet)) named.set(datasheet, { datasheet, name, group })
  return [...named.values()].sort(
    (left, right) => UNIT_GROUPS.indexOf(left.group) - UNIT_GROUPS.indexOf(right.group) || compareText(left.name, right.name),
  )
}

/** The units a list fields of a datasheet: none when it fields none, or cannot be built and so is not compared. */
export const unitsOn = (list: ComparedList, datasheet: string) => list?.[datasheet] ?? []

/**
 * The lists of a group to compare, in the group's order and at most `cap`: the base, which every list's changes are read
 * from, the open list and the one it is compared with always, then the rest as the group orders them.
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
 * A unit's loadout as the player reads it, so two units the player cannot tell apart are the same unit, however their
 * saved choices are written: a squad resized and set back saves its size where the other leaves the default.
 */
const loadoutKey = ({ points: _points, place: _place, wargear, upgrades, ...unit }: ComparedUnit) =>
  canonicalJson({
    ...unit,
    wargear: wargear.toSorted((left, right) => compareText(left.name, right.name)),
    upgrades: upgrades.toSorted(compareText),
  })

/** How far apart two loadouts read: a weapon swapped counts for more than a resize, so a resized squad pairs with its own kind. */
const distance = (loadout: LoadoutChange) =>
  2 * new Set([...loadout.gained, ...loadout.lost].map((piece) => piece.name)).size +
  [loadout.models, loadout.warlord, loadout.enhancement, loadout.joins, loadout.rides].filter(Boolean).length +
  loadout.upgrades.gained.length +
  loadout.upgrades.lost.length

/** Pairs the closest loadouts of two sets of unmatched units first, taking each pair out of both sets. */
function closestPairs(before: ComparedUnit[], after: ComparedUnit[]) {
  const pairs: { from: ComparedUnit; to: ComparedUnit; change: LoadoutChange }[] = []
  while (before.length && after.length) {
    let closest = { from: 0, to: 0, change: loadoutChange(before[0]!, after[0]!) }
    before.forEach((from, fromAt) =>
      after.forEach((to, toAt) => {
        const candidate = loadoutChange(from, to)
        if (distance(candidate) < distance(closest.change)) closest = { from: fromAt, to: toAt, change: candidate }
      }),
    )
    pairs.push({ from: before.splice(closest.from, 1)[0]!, to: after.splice(closest.to, 1)[0]!, change: closest.change })
  }
  return pairs
}

/** One unit of a list read against the comparison list: the same there, added, or changed from the unit it stands for. */
export type UnitMark =
  | { unit: ComparedUnit; mark: 'same' | 'added' }
  | { unit: ComparedUnit; mark: 'changed'; from: ComparedUnit; change: LoadoutChange }

/** A list's units of one datasheet read against the comparison list's: each of its units marked, and the units only the comparison list has. */
export type CellComparison = { units: UnitMark[]; removed: ComparedUnit[] }

/**
 * How `cell` reads against `reference`: units whose loadouts match as named are the same, as in `rosterDifferences`, and of
 * the rest the closest loadouts pair up as changed ones, leaving units only one side has as added or removed.
 */
export function compareCell(cell: readonly ComparedUnit[], reference: readonly ComparedUnit[]): CellComparison {
  const matched = matchUnits(reference, cell, loadoutKey)
  const before = [...matched.changed.map(([from]) => from), ...matched.removed]
  const after = [...matched.changed.map(([, to]) => to), ...matched.added]
  const pairs = closestPairs(before, after)
  return {
    units: cell.map((unit): UnitMark => {
      const pair = pairs.find((candidate) => candidate.to === unit)
      if (pair) return { unit, mark: 'changed', from: pair.from, change: pair.change }
      return { unit, mark: after.includes(unit) ? 'added' : 'same' }
    }),
    removed: before,
  }
}

/** Whether a list fields a datasheet exactly as the comparison list does. */
export const sameCell = ({ units, removed }: CellComparison) => !removed.length && units.every(({ mark }) => mark === 'same')
