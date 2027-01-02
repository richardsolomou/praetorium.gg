import { attachedUnitList, attachedUnitName, attachmentHost, standingAttachments } from '../../../core/attachedUnits'
import type { SubmittedUnit, UnitState } from '../../../core/battle'
import { onTheTable, splitOriginKey, type UnitFormation } from '../../../core/battleUnits'
import type { CombatCarrier } from '../../../core/combatLoadout'
import { combatSurvivors, combatSurvivorSheet, lineSurvivors } from '../../../core/combatSurvivors'
import { activeCombatRules, type CombatRule, combatRuleProfiles } from '../../../core/combatRules'
import type { Datasheet } from '../../../core/datasheet'
import type { RosterPick } from '../../../core/roster'
import { apartUnits, halfLines, lostToOtherHalf } from '../../../core/unitSplit'
import { unitMove, unitRange } from '../../../core/unitReach'

/** What `combatantDatasheets` answers for one unit and each unit attached to it, as far as its reach needs. */
type Member = { selected: Datasheet; rules?: readonly CombatRule[]; carriers?: readonly CombatCarrier[] }
type Projection = (Member & { companions: readonly Member[]; vsOnly?: boolean }) | null | undefined

/**
 * The simulator applies a rule that holds without the player's choosing, as a Detachment rule's longer
 * range, from the rule rather than the sheet, so a unit only VS picks make has it applied here.
 */
const attacking = ({ selected, rules = [] }: Member, vsOnly: boolean) =>
  vsOnly ? combatRuleProfiles(selected, activeCombatRules(rules, {}), 'attacker') : selected

export type Threat = {
  key: string
  name: string
  formation: UnitFormation
  /** Null when the unit's datasheet could not be read, as for a list frozen before battles kept loadouts. */
  move: number | null
  range: number | null
}

/** The models a split unit's half began with, by the lines and wargear the whole unit was fielded with. */
type HalfModels = { models: number; wargear: readonly { name: string; count: number }[]; lines?: ReturnType<typeof halfLines> }

/** A projection of a split unit with only the weapons one half's models brought, where its list says who carries them. */
function halfOf<T extends Member>(member: T, half: HalfModels | undefined): T {
  if (!half || !member.carriers) return member
  const survivors = half.lines
    ? lineSurvivors(member.carriers, half.wargear, half.lines)
    : combatSurvivors(member.carriers, half.models, member.selected)
  return survivors ? { ...member, selected: combatSurvivorSheet(member.selected, member.carriers, survivors) } : member
}

/**
 * One request holds one state of each pick's attachment, so each half of a led squad that was split, and a
 * Leader whose half has fallen, is read in one of its own; a list frozen before battles kept loadouts has
 * no picks and asks for nothing.
 */
export function survivingUnits(units: readonly UnitState[], picks: readonly RosterPick[] = [], originals: readonly SubmittedUnit[] = []) {
  const pickOf = (unit: UnitState) => {
    const index = picks.findIndex((pick, at) => unit.entryId === pick.entryId && splitOriginKey(unit) === `${at}-${pick.entryId}`)
    return index < 0 ? null : index
  }
  const standing = units.filter((unit) => !unit.destroyed)
  const active = picks.map((_, index) => standing.some((unit) => pickOf(unit) === index))
  const inactivePicks = active.flatMap((stands, index) => (stands ? [] : [index]))
  // As the simulator fields a battle army: an attachment holds only while both halves stand.
  const picksFor = (reader?: UnitState) => {
    const apart = new Set(apartUnits(units, reader).map(pickOf))
    return standingAttachments(
      picks.map((pick, index) => (apart.has(index) ? { ...pick, attachedTo: undefined } : pick)),
      (index) => Boolean(active[index]),
    )
  }
  const splitPicks = new Set(units.flatMap((unit) => (unit.splitFrom ? [pickOf(unit)] : [])))
  const readApart = (index: number) => {
    const host = attachmentHost(picks, index)
    return splitPicks.has(host) && picks.some((_, at) => at !== host && attachmentHost(picks, at) === host)
  }
  const requests = [{ picks: picksFor(), pickIndices: [] as number[], inactivePicks }]
  const rows = attachedUnitList(standing).map(({ host, joined }) => {
    const pickIndex = pickOf(host)
    let request = 0
    if (pickIndex !== null && readApart(pickIndex)) request = requests.push({ picks: picksFor(host), pickIndices: [], inactivePicks }) - 1
    const asked = requests[request]!.pickIndices
    // Both halves of a squad nobody joined read the same, so it is asked for once.
    const at = pickIndex === null || asked.includes(pickIndex) ? asked.indexOf(pickIndex ?? -1) : asked.push(pickIndex) - 1
    const original = host.splitFrom && originals.find((unit) => unit.key === host.splitFrom!.key)
    return {
      key: host.key,
      name: attachedUnitName(
        host.name,
        joined.map((unit) => unit.name),
      ),
      formation: host.formation,
      pickIndex,
      /** The request that reads it and its place in the answer; none without a pick. */
      ...(pickIndex === null ? {} : { read: { request, at } }),
      ...(original
        ? {
            half: { models: host.models, wargear: original.wargear ?? [], lines: halfLines(host, original, false) } satisfies HalfModels,
            lost: lostToOtherHalf(host, original),
          }
        : {}),
    }
  })
  return { rows, requests }
}

type Surviving = ReturnType<typeof survivingUnits>['rows']

/** The answers to `requests`, one for each row that has a pick, in the rows' order. */
export const rowProjections = <T>(rows: Surviving, answers: readonly (readonly T[] | undefined)[]): T[] =>
  rows.flatMap(({ read }) => {
    const answer = read && answers[read.request]
    return answer ? [answer[read.at]!] : []
  })

/**
 * `projections` answer the rows that have a pick, in order (`rowProjections`); a unit with no numbers goes
 * last, in list order.
 */
export function armyThreats(rows: Surviving, projections: readonly Projection[] = []): Threat[] {
  let read = 0
  const threats = rows.map(({ key, name, formation, pickIndex, half }) => {
    const projection = pickIndex === null ? null : projections[read++]
    if (!projection) return { key, name, formation, move: null, range: null }
    const vsOnly = projection.vsOnly ?? false
    const unit = {
      sheet: attacking(halfOf(projection, half), vsOnly),
      companions: projection.companions.map((member) => ({ sheet: attacking(member, vsOnly) })),
    }
    return { key, name, formation, move: unitMove(unit), range: unitRange(unit) }
  })
  return threats.toSorted((first, second) => (threatReach(second) ?? -1) - (threatReach(first) ?? -1))
}

/** Null for a unit off the battlefield, whose reach depends on where it arrives rather than on its Move. */
export const threatReach = (threat: Threat) => (threat.move === null || !onTheTable(threat) ? null : threat.move + (threat.range ?? 0))
