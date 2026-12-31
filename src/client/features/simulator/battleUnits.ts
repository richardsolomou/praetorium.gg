import { attachedUnit } from '../../../core/attachedUnits'
import type { RosterPick } from '../../../core/roster'
import { rosterCombatIndices } from '../../../core/rosterCombatTable'
import type { CombatRoster } from './useCombatant'

/*
 * A unit's place is in `battle.units` in a battle, elsewhere in `picks`; the two run together but for a
 * split unit's second half, which stands after them and reads the pick its first half does.
 */
type Fielded = Pick<CombatRoster, 'picks' | 'battle'>

export const unitPick = ({ battle }: Fielded, unitIndex: number) => battle?.units[unitIndex]?.split?.pickIndex ?? unitIndex

/** The place of the split unit's half a unit is attached to, through another that joined it too; undefined where it is with none, as once that half has fallen. */
export function joinedHalf({ picks, battle }: Fielded, unitIndex: number): number | undefined {
  const unit = battle?.units[unitIndex]
  if (!unit) return undefined
  // Its attachment is cut once the half it joined is gone (`battleCombatRoster`), though `joins` still names that half.
  const host = picks[unitIndex]?.attachedTo
  return host === undefined ? undefined : (unit.joins ?? joinedHalf({ picks, battle }, host))
}

/**
 * A half of a split unit holds only those that joined it, while the list attaches them to the one pick
 * both halves read.
 */
export function unitPicks(roster: Fielded, unitIndex: number): readonly RosterPick[] {
  const { picks, battle } = roster
  const host = joinedHalf(roster, unitIndex) ?? unitIndex
  const split = battle?.units[host]?.split?.pickIndex
  if (split === undefined || !picks.some((pick, index) => pick.attachedTo === split && battle!.units[index]?.joins !== host)) return picks
  return picks.map((pick, index) =>
    pick.attachedTo === split && battle!.units[index]?.joins !== host ? { ...pick, attachedTo: undefined } : pick,
  )
}

const picksWithout = (
  { picks, battle }: Fielded,
  plays: (unit: NonNullable<Fielded['battle']>['units'][number], pickIndex: number) => boolean,
) =>
  battle
    ? picks.flatMap((_, at) =>
        battle.units.some((unit, index) => unit.available && unitPick({ picks, battle }, index) === at && plays(unit, at)) ? [] : [at],
      )
    : []

/** A battle army's picks with no unit to simulate. */
export const gonePicks = (roster: Fielded) => picksWithout(roster, () => true)

/**
 * The picks of a battle army whose rules don't reach the unit read, or any unit on the table where none is named: the gone ones, and
 * those off the table but for the unit's own and the ones attached to it.
 */
export function inactivePicks(roster: Fielded, unitIndex?: number): number[] {
  const pickIndex = unitIndex === undefined ? undefined : unitPick(roster, unitIndex)
  const own = pickIndex === undefined ? [] : [pickIndex, ...attachedUnit(unitPicks(roster, unitIndex!), pickIndex)]
  return picksWithout(roster, (unit, at) => !unit.offTable || own.includes(at))
}

export function comparedUnits(roster: CombatRoster): number[] {
  const { battle, picks, only, pickIndex } = roster
  const units = rosterCombatIndices(picks)
  const seconds = battle ? battle.units.flatMap((_, index) => (index < picks.length ? [] : [index])) : []
  return [...units, ...seconds].filter((index) => (!battle || battle.units[index]?.available) && (!only || index === pickIndex))
}

/**
 * One request holds one state of each pick's attachment and a battle's freeze answers a request whole or
 * not at all, so each half of a led split unit, and a Leader whose half has fallen, is read in one of its
 * own and never sends the rest of the army to the catalogue. So is each unit off the table, whose rules only its own read holds.
 */
export function unitReads(roster: CombatRoster, unitIndices: readonly number[]) {
  const units = roster.battle?.units ?? []
  const led = new Set(units.flatMap(({ joins }) => (joins === undefined ? [] : [unitPick(roster, joins)])))
  const reads: { picks: readonly RosterPick[]; pickIndices: number[]; inactivePicks: number[] }[] = [
    { picks: roster.picks, pickIndices: [], inactivePicks: inactivePicks(roster) },
  ]
  const placed = unitIndices.map((unitIndex) => {
    const pickIndex = unitPick(roster, unitIndex)
    const apart = units[unitIndex]?.joins !== undefined || led.has(pickIndex) || units[unitIndex]?.offTable
    const read = apart
      ? reads.push({ picks: unitPicks(roster, unitIndex), pickIndices: [], inactivePicks: inactivePicks(roster, unitIndex) }) - 1
      : 0
    const asked = reads[read]!.pickIndices
    const at = asked.includes(pickIndex) ? asked.indexOf(pickIndex) : asked.push(pickIndex) - 1
    return { unitIndex, read, at }
  })
  return { reads, placed }
}
