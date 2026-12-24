import type { RosterPick } from '../../../core/roster'
import { rosterCombatIndices } from '../../../core/rosterCombatTable'
import type { CombatRoster } from './useCombatant'

/*
 * A roster's unit is named by its place: in a battle, in `battle.units`, elsewhere in `picks`. The two run together but for
 * the second half of a split unit, which stands after them and reads the pick its first half does.
 */
type Fielded = Pick<CombatRoster, 'picks' | 'battle'>

/** The pick a roster's unit is read from. */
export const unitPick = ({ battle }: Fielded, unitIndex: number) => battle?.units[unitIndex]?.split?.pickIndex ?? unitIndex

/** The place of the split unit's half a unit is attached to, through another that joined it too; undefined where it is with none, as once that half has fallen. */
export function joinedHalf({ picks, battle }: Fielded, unitIndex: number): number | undefined {
  const unit = battle?.units[unitIndex]
  if (!unit) return undefined
  // Its attachment is cut once the half it joined is gone (`battleCombatRoster`), though `joins` still names that half.
  const host = picks[unitIndex]?.attachedTo
  return host === undefined ? undefined : (unit.joins ?? joinedHalf({ picks, battle }, host))
}

/** Whether a pick has a unit to simulate: its own, or either half of a split one. */
const pickAvailable = (roster: Fielded, pickIndex: number) =>
  roster.battle!.units.some((unit, index) => unit.available && unitPick(roster, index) === pickIndex)

/** A battle army's picks with no unit to simulate, whose rules reach nobody. */
export const inactivePicks = (roster: Fielded) =>
  roster.battle ? roster.picks.flatMap((_, index) => (pickAvailable(roster, index) ? [] : [index])) : []

/**
 * The list's picks as one of the roster's units is attached: a half of a split unit holds only those that joined it, while
 * the list attaches them to the one pick both halves read.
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

/** The units a roster fields in a comparison, by their place, each with what is attached to it. */
export function comparedUnits(roster: CombatRoster): number[] {
  const { battle, picks, only, pickIndex } = roster
  const units = rosterCombatIndices(picks)
  const seconds = battle ? battle.units.flatMap((_, index) => (index < picks.length ? [] : [index])) : []
  return [...units, ...seconds].filter((index) => (!battle || battle.units[index]?.available) && (!only || index === pickIndex))
}

/**
 * The reads that answer these units, each unit named with its place in one. One request holds one state of each pick's
 * attachment, and a battle's freeze answers a request whole or not at all, so each half of a led split unit, and a Leader
 * whose half has fallen, is read in one of its own and never sends the rest of the army to the catalogue.
 */
export function unitReads(roster: CombatRoster, unitIndices: readonly number[]) {
  const units = roster.battle?.units ?? []
  const led = new Set(units.flatMap(({ joins }) => (joins === undefined ? [] : [unitPick(roster, joins)])))
  const reads: { picks: readonly RosterPick[]; pickIndices: number[] }[] = [{ picks: roster.picks, pickIndices: [] }]
  const placed = unitIndices.map((unitIndex) => {
    const pickIndex = unitPick(roster, unitIndex)
    const apart = units[unitIndex]?.joins !== undefined || led.has(pickIndex)
    const read = apart ? reads.push({ picks: unitPicks(roster, unitIndex), pickIndices: [] }) - 1 : 0
    const asked = reads[read]!.pickIndices
    const at = asked.includes(pickIndex) ? asked.indexOf(pickIndex) : asked.push(pickIndex) - 1
    return { unitIndex, read, at }
  })
  return { reads, placed }
}
