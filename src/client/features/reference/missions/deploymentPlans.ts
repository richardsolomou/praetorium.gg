import type { DeploymentPlan } from '../../../../contracts/deploymentPlans'
import { attachedUnitList } from '../../../../core/attachedUnits'
import type { PlannerUnit } from './useRosterBases'

/** Whether a saved plan still places its roster: `unknown` while a unit's bases load or couldn't be read. */
export type PlanFit = 'fits' | 'stale' | 'unknown'

/**
 * A plan fits only while its roster's units are those it was saved on (the server's `unitsChanged`), and each unit it
 * placed still expands to the same bases in the same order. A catalogue update can change a pick's bases while the
 * stored units stay the same, so the server's check alone can't tell. A stale plan is never remapped: the player makes
 * a new one.
 */
export function planFit(plan: Pick<DeploymentPlan, 'unitsChanged' | 'placements'>, units: readonly PlannerUnit[]): PlanFit {
  if (plan.unitsChanged) return 'stale'
  let unknown = false
  for (const placed of plan.placements.units) {
    const unit = units.find((each) => each.pick === placed.pick)
    if (!unit) return 'stale'
    if (unit.bases === undefined || unit.failed) unknown = true
    else if (unit.bases?.length !== placed.models.length || placed.models.some((model, index) => model.base !== unit.bases![index]!.key))
      return 'stale'
  }
  return unknown ? 'unknown' : 'fits'
}

/**
 * Whether a saved plan was placed on the battlefield the board draws: `unknown` where neither the server nor the device
 * can tell, `waiting` where the server says it was placed on the layout it serves now while this device still draws an
 * older one.
 */
export type LayoutFit = 'same' | 'changed' | 'waiting' | 'unknown'

/**
 * A plan was placed on another battlefield once the server says its layout changed since, or the board drawn here isn't
 * the one it was saved on (`drawn`, the board's `battlefieldDigest`) while the server can't say it's current. Where the
 * server says it is, the device draws an older download until the current reference lands, and the plan waits for it.
 * A plan never puts its models on a battlefield it wasn't placed on: they may stand outside its zones or inside its
 * terrain.
 */
export function layoutFit(plan: Pick<DeploymentPlan, 'layoutChanged' | 'layoutFingerprint'>, drawn: string | undefined): LayoutFit {
  if (plan.layoutChanged) return 'changed'
  if (plan.layoutFingerprint && drawn && plan.layoutFingerprint !== drawn) return plan.layoutChanged === false ? 'waiting' : 'changed'
  if (plan.layoutFingerprint && drawn) return 'same'
  return plan.layoutChanged === false ? 'same' : 'unknown'
}

/**
 * A saved plan's placements as a board holds them, with the battlefield they were placed on (`battlefield`), so the board
 * shows them only while it draws that one. A device can draw an older download until the current reference lands, and
 * the placements stand on the board again once it does. Where only the server knew the battlefield, as for a plan saved
 * before fingerprints, they count as placed on the one drawn (`drawn`, null until the board knows it). None are held
 * once the server says the layout changed since.
 */
export function plannedPlacements(
  plan: Pick<DeploymentPlan, 'layoutChanged' | 'layoutFingerprint' | 'placements'>,
  drawn: string | undefined,
): { units: DeploymentPlan['placements']['units']; battlefield: string | null } {
  if (plan.layoutChanged) return { units: [], battlefield: drawn ?? null }
  return { units: plan.placements.units, battlefield: plan.layoutFingerprint ?? drawn ?? null }
}

/** A unit as the planner places, selects and moves it: a pick with every pick attached to it, the host first. */
export type PlannerGroup = PlannerUnit & { members: readonly PlannerUnit[] }

/**
 * The roster's units with each attached unit joined to the one it is attached to, as they deploy and move together. The
 * group is named for all of its members and has all their bases, host first; it loads while any member loads and fails
 * where any member's read failed. A plan still stores each pick's models on their own, so plans saved before a unit was
 * joined keep fitting. A unit whose host isn't among the units stands alone.
 */
export function plannerGroups(units: readonly PlannerUnit[]): PlannerGroup[] {
  const keyed = units.map((unit) => ({ unit, key: unit.pick, attachedTo: unit.host }))
  return attachedUnitList(keyed).map(({ host: { unit: host }, joined }) => {
    const members = [host, ...joined.map((each) => each.unit)]
    if (members.length === 1) return { ...host, members }
    const failed = members.some((member) => member.failed)
    const bases = members.some((member) => member.bases === undefined) ? undefined : members.flatMap((member) => member.bases ?? [])
    return {
      pick: host.pick,
      name: members.map((member) => member.name).join(' + '),
      bases: failed ? null : bases?.length === 0 ? null : bases,
      ...(failed ? { failed } : {}),
      members,
    }
  })
}

/**
 * Whether a group is down: at least one member is placed and every member with bases is. A plan saved before a leader
 * joined its unit holds the unit without the leader, so the group stays to place until the leader is down too; a
 * member whose bases are loading, failed or unknown cannot be placed, so it never holds the group back, but it never
 * counts as down on its own either.
 */
export function groupComplete(group: PlannerGroup, isPlaced: (pick: number) => boolean) {
  return (
    group.members.some((member) => isPlaced(member.pick)) && group.members.every((member) => !member.bases?.length || isPlaced(member.pick))
  )
}
