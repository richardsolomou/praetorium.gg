import type { DeploymentPlan } from '../../../../contracts/deploymentPlans'
import { attachedUnitList } from '../../../../core/attachedUnits'
import type { PlannerUnit } from './useRosterBases'

/** Whether a saved plan still places its roster: `unknown` while a unit's bases load or couldn't be read. */
export type PlanFit = 'fits' | 'stale' | 'unknown'

/**
 * A catalogue update can change a pick's bases while the stored units stay the same, so the server's `unitsChanged` alone
 * can't tell.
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
 * A plan never puts its models on a battlefield it wasn't placed on, where they may stand outside its zones or inside its
 * terrain, so one placed on a newer layout than this device draws waits for the download.
 */
export function layoutFit(plan: Pick<DeploymentPlan, 'layoutChanged' | 'layoutFingerprint'>, drawn: string | undefined): LayoutFit {
  if (plan.layoutChanged) return 'changed'
  if (plan.layoutFingerprint && drawn && plan.layoutFingerprint !== drawn) return plan.layoutChanged === false ? 'waiting' : 'changed'
  if (plan.layoutFingerprint && drawn) return 'same'
  return plan.layoutChanged === false ? 'same' : 'unknown'
}

/** A plan saved before fingerprints counts as placed on the battlefield drawn (`drawn`, null until the board knows it). */
export function plannedPlacements(
  plan: Pick<DeploymentPlan, 'layoutChanged' | 'layoutFingerprint' | 'placements'>,
  drawn: string | undefined,
): { units: DeploymentPlan['placements']['units']; battlefield: string | null } {
  if (plan.layoutChanged) return { units: [], battlefield: drawn ?? null }
  return { units: plan.placements.units, battlefield: plan.layoutFingerprint ?? drawn ?? null }
}

/** A unit as the planner places, selects and moves it: a pick with every pick attached to it, the host first. */
export type PlannerGroup = PlannerUnit & { members: readonly PlannerUnit[] }

/** A plan still stores each pick's models on their own, so plans saved before a unit was joined keep fitting. */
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
 * A plan saved before a leader joined its unit stays to place until the leader is down too, while a member whose bases are
 * loading, failed or unknown never holds the group back.
 */
export function groupComplete(group: PlannerGroup, isPlaced: (pick: number) => boolean) {
  return (
    group.members.some((member) => isPlaced(member.pick)) && group.members.every((member) => !member.bases?.length || isPlaced(member.pick))
  )
}
