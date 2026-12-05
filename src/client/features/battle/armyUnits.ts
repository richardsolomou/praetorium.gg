import { attachedHost } from '../../../core/attachedUnits'
import type { UnitState } from '../../../core/battle'
import { frozenAttaches, rosterShelves } from '../rosters/builder/shelves'

/**
 * An army on the shelves a roster is read by, with the units it has lost set aside.
 *
 * The same shelves, order, and attached units as the roster, so an army is found the
 * same way mid-battle as it was while it was being written. A destroyed unit leaves its
 * shelf rather than sitting on it greyed out: what is left on the table is the question
 * this list is read to answer. A bodyguard unit is the exception while a character who
 * joined it still stands: it keeps its place, so its characters are found where the
 * player last saw them rather than scattered to their own shelves.
 *
 * `leads` says whether this list's Warlord leads its side, since allies field one between them.
 */
export function armyShelves(units: readonly UnitState[], leads: boolean) {
  const holding = heldByStanding(units)
  return rosterShelves(
    units
      .filter((unit) => !unit.destroyed || holding.has(unit.key))
      .map((unit) => ({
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
}

/**
 * Every unit a standing unit is attached through: its bodyguard, and a Command Squad a Loyal Protector joined on the way.
 * A loop has no bottom, so its units stand alone, as `attachedHost` draws them, and none is held.
 */
function heldByStanding(units: readonly UnitState[]): Set<string> {
  const held = new Set<string>()
  for (const unit of units) {
    if (unit.destroyed) continue
    const host = attachedHost(units, unit)
    // The same lookup `attachedHost` walks, so this reaches the host it found.
    for (let next = unit; next !== host;) {
      const joined = units.find((candidate) => candidate.key === next.attachedTo)
      if (!joined) break
      held.add(joined.key)
      next = joined
    }
  }
  return held
}
