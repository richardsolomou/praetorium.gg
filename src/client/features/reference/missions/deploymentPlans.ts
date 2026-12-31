import type { DeploymentPlacements, DeploymentPlan } from '../../../../contracts/deploymentPlans'
import { attachedUnitList } from '../../../../core/attachedUnits'
import { digestOf } from '../../../../core/battleParts'
import type { RosterPick } from '../../../../core/roster'
import { normalisePicks } from '../../rosters/rosterPicks'
import type { PlannerUnit } from './useRosterBases'

/** What finds a unit again in a roster that changed: its datasheet, and how it was built. */
export type UnitIdentity = { entry: string; build: string }

export const unitIdentities = (picks: readonly RosterPick[]): UnitIdentity[] =>
  normalisePicks(picks).map(({ entryId, models, choices, spreads, toggles, vs }) => ({
    entry: entryId,
    build: digestOf(JSON.stringify([models, choices, spreads, toggles, vs])),
  }))

/**
 * A saved plan's placements on the roster as it is now (`now`, in pick order), whose units can have changed since. Each finds the unit
 * built as it was before any takes one of the same datasheet built otherwise, whose models it may not fit, and leaves with a unit that
 * is gone. Units built alike keep their order.
 */
export function followUnits(units: DeploymentPlacements['units'], now: readonly UnitIdentity[]): DeploymentPlacements['units'] {
  // A plan saved before datasheets were stored has only its units' places to go by.
  if (units.some((unit) => unit.entry === undefined)) return units
  type Unit = (typeof units)[number]
  const alike = (unit: Unit, at: number) => now[at]?.entry === unit.entry
  const same = (unit: Unit, at: number) => alike(unit, at) && now[at]!.build === unit.build
  if (units.every((unit) => same(unit, unit.pick))) return units
  const free = new Set(now.keys())
  const found = new Map<Unit, number>()
  const claim = (unit: Unit, pick: number | undefined) => {
    if (pick === undefined) return
    found.set(unit, pick)
    free.delete(pick)
  }
  const ordered = units.toSorted((left, right) => left.pick - right.pick)
  for (const unit of ordered)
    claim(
      unit,
      [...free].find((at) => same(unit, at)),
    )
  for (const unit of ordered)
    if (!found.has(unit))
      claim(
        unit,
        [unit.pick, ...free].find((at) => free.has(at) && alike(unit, at)),
      )
  return units.flatMap((unit) => {
    const pick = found.get(unit)
    return pick === undefined ? [] : [{ ...unit, pick }]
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
