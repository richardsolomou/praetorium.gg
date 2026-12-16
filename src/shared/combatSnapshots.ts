import { attachmentHost } from '../core/attachedUnits'
import { remember } from '../core/collections'
import { targetWounds } from '../core/combat'
import type { CombatantSnapshot } from '../core/combatMatchup'
import { combatRuleSelections } from '../core/combatRules'
import { combatUnitTarget } from '../core/combatUnit'
import { datasheetProfilesByKind } from '../core/datasheetStructure'
import { carrierModelProfiles } from '../core/combatLoadout'
import type { RosterPick } from '../core/roster'
import { unitMove } from '../core/unitReach'
import { withFreeWargear } from './combatLoadouts'
import type { LoadedCatalogue } from './catalogueIndex'
import type { calculateRosterPrice } from './pricing'
import { foughtList, type FoughtList } from './rosterDetachments'
import { foughtCombatant, type rosterCombatant, rosterProjectionCache } from './rosterCombatRules'
import { rosterDatasheetSelections } from './rosterDatasheetContext'
import type { LoadedRules } from './rules'

export type CombatProjection = NonNullable<ReturnType<typeof rosterCombatant>>

/** The unit at full strength with the selected rules active, as the simulator fields it. */
export function combatantSnapshot(projection: CombatProjection, selection: ReturnType<typeof combatRuleSelections>): CombatantSnapshot {
  return {
    sheet: projection.selected,
    bodyguard: true,
    models: projection.models,
    startingModels: projection.models,
    damage: 0,
    carriers: projection.carriers,
    rules: selection.active(projection.rules),
    ruleChoices: selection.choices,
    appliedDefenceSources: selection.appliedDefenceSources(projection.rules),
    companions: projection.companions.map((member) => ({
      sheet: member.selected,
      bodyguard: false,
      models: member.models,
      startingModels: member.models,
      damage: 0,
      carriers: member.carriers,
      rules: selection.active(member.rules),
      appliedDefenceSources: selection.appliedDefenceSources(member.rules),
    })),
  }
}

const passiveRules = (projection: CombatProjection) =>
  combatRuleSelections([...projection.rules, ...projection.companions.flatMap((member) => member.rules)], {})

/** A unit as the simulator fields it, with its passive rules switched on. */
export function defaultSnapshot(projection: CombatProjection) {
  return combatantSnapshot(projection, passiveRules(projection))
}

type DefenceTarget = NonNullable<ReturnType<typeof combatUnitTarget>['target']>
const roll = (value: number | null | undefined) => (value ? `${value}+` : '–')

/** A characteristic that changes, as "M 12\" → 8\"", and whether any model ends up worse off in it. */
export type CharacteristicChange = { change: string; worse: boolean }

/** Each model's value of a characteristic, best last, so two units compare model by model whichever models changed. */
const perModel = (target: DefenceTarget, rank: (group: DefenceTarget['groups'][number], unit: DefenceTarget) => number) =>
  target.groups.flatMap((group) => Array.from({ length: group.models }, () => rank(group, target))).toSorted((left, right) => left - right)

// A roll needed to save, where none at all is worse than any.
const saveRank = (value: number | null | undefined) => -(value || 7)

/**
 * What changes between a unit as measured and as `after`, as "M 12\" → 8\"": its Move and objective control, then
 * its Toughness, save, invulnerable save, Wounds and Feel No Pain as the simulator defends it, which counts a save that
 * wargear gives as a rule, such as Shieldvanes'.
 */
function characteristicChanges(before: CombatantSnapshot, after: CombatantSnapshot) {
  const changes: CharacteristicChange[] = []
  const [moved, moving] = [unitMove(before), unitMove(after)]
  if (moved !== moving) changes.push({ change: `M ${moved}" → ${moving}"`, worse: moving < moved })
  const [held, holding] = [unitTotal(before, 'objective-control'), unitTotal(after, 'objective-control')]
  if (held !== null && holding !== null && held !== holding) changes.push({ change: `OC ${held} → ${holding}`, worse: holding < held })
  const [was, now] = [combatUnitTarget(before, 'ranged').target, combatUnitTarget(after, 'ranged').target]
  if (!was || !now) return changes
  // Wargear on some models splits them into a group of their own, so each characteristic counts the models at each
  // value: a split alone changes nothing, a model moving from one value to another does. A single value prints bare.
  const values = (target: DefenceTarget, read: (group: DefenceTarget['groups'][number], unit: DefenceTarget) => string) => {
    const models = new Map<string, number>()
    for (const group of target.groups) models.set(read(group, target), (models.get(read(group, target)) ?? 0) + group.models)
    return models.size === 1
      ? [...models.keys()][0]!
      : [...models]
          .toSorted(([left], [right]) => left.localeCompare(right))
          .map(([value, count]) => `${value} ×${count}`)
          .join('/')
  }
  const compare = (
    label: string,
    read: (group: DefenceTarget['groups'][number], unit: DefenceTarget) => string,
    rank: (group: DefenceTarget['groups'][number], unit: DefenceTarget) => number,
  ) => {
    const [from, to] = [values(was, read), values(now, read)]
    if (from === to) return
    const [ranked, ranking] = [perModel(was, rank), perModel(now, rank)]
    changes.push({ change: `${label} ${from} → ${to}`, worse: ranking.some((value, at) => value < (ranked[at] ?? -Infinity)) })
  }
  compare(
    'T',
    (group) => `${group.toughness}`,
    (group) => group.toughness,
  )
  compare(
    'Sv',
    (group) => roll(group.save),
    (group) => saveRank(group.save),
  )
  compare(
    'Invulnerable save',
    (group) => roll(group.invulnerable),
    (group) => saveRank(group.invulnerable),
  )
  compare(
    'W',
    (group) => `${group.wounds}`,
    (group) => group.wounds,
  )
  compare(
    'Feel No Pain',
    (group, unit) => roll(group.feelNoPain ?? unit.feelNoPain),
    (group, unit) => saveRank(group.feelNoPain ?? unit.feelNoPain),
  )
  return changes
}

type FieldedRoster = { catalogueId: string; detachmentIds: string[]; picks: RosterPick[] }

/** Fields one unit of a list, with the leaders and support units attached to it, as the simulator does. */
const fielding =
  (loaded: LoadedCatalogue, rules: LoadedRules | null, roster: FoughtList<FieldedRoster>) =>
  (
    picks: RosterPick[],
    pickIndex: number,
    prepared = rosterDatasheetSelections(loaded, { ...roster, picks }),
    cache = rosterProjectionCache(),
  ) =>
    foughtCombatant(loaded, rules, { ...roster, picks, pickIndex }, prepared, { attachmentChoices: false, cache })

type PricedUnit = NonNullable<ReturnType<typeof calculateRosterPrice>>['units'][number]

/** A unit fielded with every member it holds: one whose datasheet is missing leaves a part no measurement covers. */
const whole = (projection: ReturnType<typeof rosterCombatant>): projection is CombatProjection =>
  Boolean(projection) && !projection!.attachmentErrors.some((error) => 'unloaded' in error)

/**
 * What taking one free wargear option (`freeWargear`) on a pick would change on the unit the pick fields in, from that
 * unit fielded again with it taken, or null when the unit can't be fielded to tell. Each unit is fielded as the list has
 * it once, unless `measured` gives it already. Every pick carries its catalogue.
 */
export function freeWargearChangesIn(loaded: LoadedCatalogue, rules: LoadedRules | null, stored: FieldedRoster) {
  // Filtered to the Detachments the list buys once, so each unit's projection reuses the selections prepared from it.
  const roster = foughtList(loaded, stored)
  const project = fielding(loaded, rules, roster)
  // Built on first use, so a list leaving no free wargear off fields nothing again.
  let listed: { prepared: ReturnType<typeof rosterDatasheetSelections>; cache: ReturnType<typeof rosterProjectionCache> } | undefined
  const fielded = new Map<number, CombatantSnapshot | null>()
  const asListed = (host: number) =>
    remember(fielded, host, () => {
      listed ??= { prepared: rosterDatasheetSelections(loaded, roster), cache: rosterProjectionCache() }
      const projection = project(roster.picks, host, listed.prepared, listed.cache)
      return whole(projection) ? defaultSnapshot(projection) : null
    })
  return (
    unit: PricedUnit,
    choice: PricedUnit['choices'][number],
    option: PricedUnit['choices'][number]['options'][number],
    measured?: CombatantSnapshot,
  ): CharacteristicChange[] | null => {
    const host = attachmentHost(roster.picks, unit.key)
    const before = measured ?? asListed(host)
    if (!before) return null
    const taken = withFreeWargear(loaded, roster.catalogueId, roster.picks[unit.key]!, unit.size.models, choice, option)
    const projected = project(
      roster.picks.map((pick, at) => (at === unit.key ? { ...pick, ...taken } : pick)),
      host,
    )
    return whole(projected) ? characteristicChanges(before, defaultSnapshot(projected)) : null
  }
}

/**
 * Every model's characteristic, summed over the unit and everything attached to it: Wounds as the simulator fields them,
 * with any its wargear and rules add, as a shield bearer's, and objective control as its lines print it. A unit the
 * simulator cannot field, as one with an invulnerable save it cannot read, counts its Wounds as its lines print them.
 */
export function unitTotal(snapshot: CombatantSnapshot, kind: 'wounds' | 'objective-control'): number | null {
  if (kind === 'wounds') {
    const { target } = combatUnitTarget(snapshot, 'ranged')
    if (target) return targetWounds(target)
  }
  let total = 0
  for (const member of [snapshot, ...(snapshot.companions ?? [])]) {
    const profiles = datasheetProfilesByKind(member.sheet).unit
    const values = profiles.map((profile) => Number.parseInt(profile.values.find((value) => value.kind === kind)?.value ?? '', 10))
    if (!values.length || values.some((value) => !Number.isFinite(value))) return null
    if (values.every((value) => value === values[0])) {
      total += values[0]! * member.models
      continue
    }
    let counted = 0
    for (const carrier of member.carriers ?? []) {
      if (carrier.unitWide) continue
      const matches = carrierModelProfiles(carrier, profiles)
      if (matches.length !== 1) return null
      total += values[matches[0]!]! * carrier.models
      counted += carrier.models
    }
    if (counted !== member.models) return null
  }
  return total
}
