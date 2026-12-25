import { attachedUnitList, attachedUnitName, attachedUnits, type AttachedUnit } from '../../../../core/attachedUnits'
import { isFirstHalf, transportLabel } from '../../../../core/battle'
import { nicknamedUnit } from '../../../../core/unitNotes'
import type { UnitSplit } from '../../../../core/unitSplit'
import type { Army } from '../../../sides'
import { shelvesOf } from '../../../unitGroups'
import { halvesTogether } from '../armyUnits'

/**
 * The army as this step asks about it: the units it is played as, deep strike first.
 *
 * A character and the unit he joined arrive together, so they are one row, kept on the
 * shelf the joined unit sits on. Which section it belongs in is decided by what the
 * whole unit can do rather than by the character's own datasheet, because deep strike
 * asks that every model in the unit has the ability. The second half of a split unit follows its first.
 */
export function reserveSections(units: Army['units']) {
  const attached = halvesTogether(attachedUnitList(units), (unit) => unit.host)
  const ordered = shelvesOf(attached, (unit) => unit.host.group).flatMap((shelf) => shelf.units)
  const deepStrike = ordered.filter((unit) => unit.formationOptions.includes('deep-strike'))
  const strategicReserves = ordered.filter((unit) => !unit.formationOptions.includes('deep-strike'))

  return [
    ...(deepStrike.length ? [{ label: 'Deep strike', units: deepStrike }] : []),
    ...(strategicReserves.length ? [{ label: 'Strategic reserves', units: strategicReserves }] : []),
  ]
}

export function reserveUnitLabel(units: AttachedUnit<Army['units'][number]>[], unit: AttachedUnit<Army['units'][number]>): string {
  const name =
    transportLabel(
      units.map((entry) => entry.host),
      unit.host.key,
    ) ?? unit.host.name
  return attachedUnitName(
    name,
    unit.joined.map((entry) => nicknamedUnit(entry.name, entry.nickname)),
  )
}

/** How a unit is split now, as a command to split it so would say it; null for a whole unit. */
export function standingSplit(units: Army['units'], unitKey: string): UnitSplit | null {
  const first = units.find((unit) => unit.key === unitKey && isFirstHalf(unit))
  if (!first?.embarkedIn) return null
  const second = units.find((unit) => unit.splitFrom?.key === unitKey && unit !== first)
  const keeps = second?.splitFrom?.without ? 1 : first.splitFrom?.without ? 2 : undefined
  return {
    transportKey: first.embarkedIn,
    models: first.modelLines?.map((line) => line.models) ?? [first.models],
    joined: attachedUnits(units, unitKey).flatMap(({ key }) => (key === unitKey ? [] : [key])),
    ...(keeps ? { keeps } : {}),
  }
}
