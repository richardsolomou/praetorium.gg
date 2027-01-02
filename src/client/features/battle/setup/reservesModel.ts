import { attachedUnitList, attachedUnitName, attachedUnits, type AttachedUnit } from '../../../../core/attachedUnits'
import { attachedUnitLabels, isFirstHalf } from '../../../../core/battleUnits'
import type { UnitSplit } from '../../../../core/unitSplit'
import type { Army } from '../../../sides'
import { shelvesOf } from '../../../unitGroups'
import { formationLabel } from '../../../text'
import { type Load, loadOf } from '../../rosters/builder/startModel'
import { halvesTogether } from '../armyUnits'

type Unit = Army['units'][number]
export type ReserveUnit = AttachedUnit<Unit>
/** A unit with those that start inside it; `load` is null where it carries nobody or its capacity is unknown. */
export type ReserveEntry = { unit: ReserveUnit; aboard: ReserveUnit[]; load: Load | null }

export const reserveUnits = (units: Army['units']): ReserveUnit[] =>
  shelvesOf(
    halvesTogether(attachedUnitList(units), (unit) => unit.host),
    (unit) => unit.host.group,
  ).flatMap((shelf) => shelf.units)

export const unitPoints = ({ host, joined }: ReserveUnit) => [host, ...joined].reduce((total, member) => total + member.points, 0)

/**
 * The units by where they start, those held back first, as Plan reserves shows them. A character and the unit he joined are one row, and
 * a passenger stands under its transport, as it starts wherever that does.
 */
export function reserveGroups(units: Army['units']) {
  const rows = reserveUnits(units)
  const carried = (unit: ReserveUnit) => rows.some(({ host }) => host.key === unit.host.embarkedIn)
  const entries = rows
    .filter((unit) => !carried(unit))
    .map((unit): ReserveEntry => {
      const aboard = rows.filter((other) => other.host.embarkedIn === unit.host.key)
      const passengers = units.filter((other) => other.embarkedIn === unit.host.key)
      return { unit, aboard, load: aboard.length ? loadOf(unit.host, passengers) : null }
    })
  return (['deep-strike', 'strategic-reserves', 'battlefield'] as const).flatMap((formation) => {
    const here = entries.filter(({ unit }) => (unit.host.formation === 'embarked' ? 'battlefield' : unit.host.formation) === formation)
    const all = here.flatMap(({ unit, aboard }) => [unit, ...aboard])
    return here.length
      ? [
          {
            formation,
            label: formationLabel(formation),
            entries: here,
            count: all.length,
            points: all.reduce((total, unit) => total + unitPoints(unit), 0),
          },
        ]
      : []
  })
}

/** Numbered by the whole army's own order, as the step's sections reorder their units. */
export function reserveUnitLabel(army: Army['units'], unit: AttachedUnit<Army['units'][number]>): string {
  const { name, joined } = attachedUnitLabels(army, unit)
  return attachedUnitName(name, joined)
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
