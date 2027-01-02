import { remainingUnits } from '../../../core/attachedUnits'
import type { UnitState } from '../../../core/battle'
import { isSecondHalf } from '../../../core/battleUnits'
import { frozenAttaches, rosterShelves } from '../rosters/builder/shelves'

/**
 * The shelves, order and attached units of a roster, with destroyed units set aside, except a bodyguard
 * whose character still stands, which keeps its place; `leads` says whether this list's Warlord leads its
 * side, since allies field one between them.
 */
export function armyShelves(units: readonly UnitState[], leads: boolean) {
  const shelves = rosterShelves(
    remainingUnits(units).map((unit) => ({
      unit,
      key: unit.key,
      attachedTo: unit.attachedTo,
      attaches: frozenAttaches(unit.joined),
      group: unit.group ?? 'other',
      name: unit.name,
      warlord: leads && unit.warlord === true,
    })),
    'attached',
  )
  return shelves.map((shelf) => ({ ...shelf, entries: halvesTogether(shelf.entries, ([host]) => host!.unit) }))
}

export function halvesTogether<T>(items: readonly T[], unitOf: (item: T) => Pick<UnitState, 'key' | 'splitFrom'>): T[] {
  const placed = new Set<string>()
  return items.flatMap((item) => {
    const split = unitOf(item).splitFrom?.key
    if (split === undefined) return [item]
    if (placed.has(split)) return []
    placed.add(split)
    const halves = items.filter((other) => unitOf(other).splitFrom?.key === split)
    return halves.toSorted((left, right) => Number(isSecondHalf(unitOf(left))) - Number(isSecondHalf(unitOf(right))))
  })
}
