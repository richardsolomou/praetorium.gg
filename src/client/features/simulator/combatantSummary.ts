import { attachedUnit } from '../../../core/attachedUnits'
import type { FieldedPoints } from '../../../core/combatPoints'
import type { Combatant } from './useCombatant'

/**
 * What the list pays for each unit fielded together, the main one first, at the size it was fielded; null when any has
 * no points, so nothing is worked out from a price that is missing.
 */
export function combatantPoints({ snapshot, sheets, price, pickIndex, battleUnit }: Combatant): FieldedPoints[] | null {
  if (!snapshot) return null
  const members = [
    { index: pickIndex, models: snapshot.startingModels },
    ...(snapshot.companions ?? []).map((companion, at) => ({
      index: sheets.data?.companions[at]?.pickIndex ?? -1,
      models: companion.startingModels,
    })),
  ]
  const fielded = members.map(({ index, models }) => ({
    // Half of a split unit is worth its own half of the points.
    points: (index === pickIndex ? battleUnit?.split?.points : undefined) ?? price.data?.units[index]?.points ?? 0,
    models: models ?? 0,
  }))
  return fielded.every(({ points, models }) => points > 0 && models > 0) ? fielded : null
}

export const totalPoints = (fielded: readonly FieldedPoints[]) => fielded.reduce((total, { points }) => total + points, 0)

/** The selected unit, everything attached to it, and its roster, so a recent simulation names them too. */
export function joinedUnitName(combatant: Combatant) {
  const { pickIndex, picks, price, rosterName, battleUnit } = combatant
  const unit = [pickIndex, ...attachedUnit(picks.positioned, pickIndex)]
    .flatMap((index) => (index === pickIndex && battleUnit?.split ? battleUnit.name : (price.data?.units[index]?.name ?? [])))
    .join(' + ')
  return (rosterName ? `${unit} · ${rosterName}` : unit).slice(0, 200)
}
