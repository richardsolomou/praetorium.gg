import type { DeploymentPlacements, DeploymentPlan } from '../../../../contracts/deploymentPlans'
import { attachedUnitList } from '../../../../core/attachedUnits'
import { digestOf } from '../../../../core/battleParts'
import type { RosterPick } from '../../../../core/roster'
import { normalisePicks } from '../../rosters/rosterPicks'
import type { PlannerUnit } from './useRosterBases'

/** What each unit of a roster is, in pick order: a digest of how it is built, then its datasheet. */
export const unitIdentities = (picks: readonly RosterPick[]) =>
  normalisePicks(picks).map(
    ({ entryId, models, choices, spreads, toggles, vs }) =>
      `${digestOf(JSON.stringify([models, choices, spreads, toggles, vs]))} ${entryId}`,
  )

const datasheetOf = (identity: string) => identity.slice(identity.indexOf(' ') + 1)

/** The longest run of units the two rosters share in the same order, as pairs of their places. */
function sharedRun(before: readonly string[], now: readonly string[]) {
  const longest = Array.from({ length: before.length + 1 }, () => Array.from({ length: now.length + 1 }, () => 0))
  for (let from = before.length - 1; from >= 0; from--)
    for (let to = now.length - 1; to >= 0; to--)
      longest[from]![to] =
        before[from] === now[to] ? longest[from + 1]![to + 1]! + 1 : Math.max(longest[from + 1]![to]!, longest[from]![to + 1]!)
  const pairs: [number, number][] = []
  for (let from = 0, to = 0; from < before.length && to < now.length;)
    if (before[from] === now[to]) pairs.push([from++, to++])
    else if (longest[from + 1]![to]! >= longest[from]![to + 1]!) from++
    else to++
  return pairs
}

const placesOf = (identity: string, lineup: readonly string[]) => [...lineup.keys()].filter((at) => lineup[at] === identity)

/**
 * Where each unit of a roster stands once it has changed, by its place before. Units built alike keep their order while there are as many
 * of them. Where there are not, the units both rosters hold in the same order tell which went or came. Then a unit that moved finds
 * itself, and one built otherwise since is the next of its datasheet left over.
 */
export function unitsAfter(before: readonly string[], now: readonly string[]): ReadonlyMap<number, number> {
  const found = new Map<number, number>()
  for (const identity of new Set(before)) {
    const [were, are] = [placesOf(identity, before), placesOf(identity, now)]
    if (were.length === are.length) were.forEach((from, at) => found.set(from, are[at]!))
  }
  for (const [from, to] of sharedRun(before, now))
    if (placesOf(before[from]!, before).length !== placesOf(before[from]!, now).length) found.set(from, to)
  const free = new Set(now.keys())
  for (const to of found.values()) free.delete(to)
  for (const same of [(identity: string) => identity, datasheetOf])
    for (const [from, identity] of before.entries()) {
      if (found.has(from)) continue
      const to = [...free].find((at) => same(now[at]!) === same(identity))
      if (to === undefined) continue
      found.set(from, to)
      free.delete(to)
    }
  return found
}

/** A saved plan's placements on the roster as it is now (`now`): each follows its unit, or leaves with it. */
export function followUnits({ units, lineup }: DeploymentPlacements, now: readonly string[]): DeploymentPlacements['units'] {
  // A plan saved before the lineup was stored has only its units' places to go by.
  if (!lineup) return units
  const after = unitsAfter(lineup, now)
  return units.flatMap((unit) => {
    const pick = after.get(unit.pick)
    return pick === undefined ? [] : [{ ...unit, pick }]
  })
}

/** A plan saved before fingerprints counts as placed on the battlefield drawn (`drawn`, null until the board knows it). */
export function plannedPlacements(
  plan: Pick<DeploymentPlan, 'layoutChanged' | 'layoutFingerprint' | 'placements'>,
  drawn: string | undefined,
): Pick<DeploymentPlacements, 'units' | 'circles'> & { battlefield: string | null } {
  if (plan.layoutChanged) return { units: [], battlefield: drawn ?? null }
  const { units, circles } = plan.placements
  return { units, ...(circles && { circles }), battlefield: plan.layoutFingerprint ?? drawn ?? null }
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
