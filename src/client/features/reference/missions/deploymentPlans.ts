import type { DeploymentPlacements, DeploymentPlan } from '../../../../contracts/deploymentPlans'
import { attachedUnitList } from '../../../../core/attachedUnits'
import type { PlannerUnit } from './useRosterBases'

/**
 * A saved plan's placements on the roster as it is now, whose units (`entries`, their datasheets in pick order) can have changed since:
 * each finds its unit again by its datasheet, and leaves with it. Identical units keep their order.
 */
export function followUnits(units: DeploymentPlacements['units'], entries: readonly string[]): DeploymentPlacements['units'] {
  // A plan saved before datasheets were stored has only its units' places to go by.
  if (units.some((unit) => unit.entry === undefined) || units.every((unit) => entries[unit.pick] === unit.entry)) return units
  const free = new Set(entries.keys())
  return units
    .toSorted((left, right) => left.pick - right.pick)
    .flatMap((unit) => {
      const pick = [...free].find((each) => entries[each] === unit.entry)
      if (pick === undefined) return []
      free.delete(pick)
      return [{ ...unit, pick }]
    })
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
