import type { PriceInput } from '../contracts/schemas'
import { attachedUnitList, attachmentHost } from '../core/attachedUnits'
import { remember, uniqueBy } from '../core/collections'
import { targetWounds, type CombatPhase } from '../core/combat'
import {
  combatMatchup,
  strongestWeaponPreferences,
  type CombatAnswer,
  type CombatRequest,
  type CombatantSnapshot,
} from '../core/combatMatchup'
import type { CombatRecovery } from '../core/combatRecovery'
import { combatRuleRecord, combatRuleSelections, type CombatRuleRecord } from '../core/combatRules'
import { combatUnitTarget } from '../core/combatUnit'
import { datasheetProfilesByKind } from '../core/datasheetStructure'
import { carrierModelProfiles } from '../core/combatLoadout'
import type { RosterPick } from '../core/roster'
import {
  REFERENCE_ATTACKERS,
  gradedTargets,
  type GradedEntry,
  type GradedUnit,
  type ReferenceTargetKey,
  type WargearLeftOut,
} from '../core/rosterGrades'
import { freeWargear, withFreeWargear } from './combatLoadouts'
import type { LoadedCatalogue } from './catalogueIndex'
import { calculateRosterPrice } from './pricing'
import { foughtList, type FoughtList } from './rosterDetachments'
import { foughtCombatant, type rosterCombatant, rosterProjectionCache } from './rosterCombatRules'
import { rosterDatasheetSelections } from './rosterDatasheetContext'
import type { LoadedRules } from './rules'
import { gradeReadingsIn } from './textFacts'
import { ADVANCE_AND_CHARGE, unitMove, unitMoveFrom } from '../core/unitReach'
import { vsCoreAbilitiesOf } from './vsDataCoreAbilities'
import { vsDefinitionsOf } from './vsDataBuild'
import { abilityRecordFacts, vsRecordFactsOf } from './vsDataLegality'
import { datasheetIn, vsDataAbilityIdOf, vsDetachmentRules } from './catalogue'
import { matchesKeywordSelector } from '../core/keywords'
import { vsHeldAbilities } from '../core/vsDataRoster'

export type CombatProjection = NonNullable<ReturnType<typeof rosterCombatant>>
/** A reference unit every list is measured against, with its total wounds, and an attacker with the phases of its turn. */
export type ReferenceUnit = { snapshot: CombatantSnapshot; wounds: number; turn?: readonly CombatPhase[] }
export type GradeReferences = {
  targets: Partial<Record<ReferenceTargetKey, ReferenceUnit>>
  /** The units whose shooting a unit has to survive. */
  attackers: readonly ReferenceUnit[]
}

/**
 * A reference target fielded as `copies` of itself in one unit, so a unit's damage can run past the first copy
 * without carrying over between models; `wounds` stays one copy's.
 */
export function referenceTarget(snapshot: CombatantSnapshot, copies: number): ReferenceUnit | null {
  const models = snapshot.models * copies
  const wounds = unitTotal(snapshot, 'wounds')
  return wounds === null ? null : { snapshot: { ...snapshot, models, startingModels: models }, wounds }
}

/** A reference target or attacker as `rosterGrades` names it; a target fields `copies` of itself. */
type ReferenceSpec = { faction: string; unit: string; models?: number; copies?: number; turn?: readonly CombatPhase[] }

/** The reference units a battle size grades against, each built by `build`, leaving out any the data cannot field. */
export async function gradeReferences(
  limit: number,
  build: (key: string, unit: ReferenceSpec) => Promise<ReferenceUnit | null>,
): Promise<GradeReferences> {
  const [targets, attackers] = await Promise.all([
    Promise.all(gradedTargets(limit).map(async (target) => [target.key, await build(target.key, target)] as const)),
    Promise.all(REFERENCE_ATTACKERS.map((attacker) => build(attacker.key, attacker))),
  ])
  return {
    targets: Object.fromEntries(targets.filter(([, unit]) => unit)),
    attackers: attackers.filter((unit) => unit !== null),
  }
}

/** A reference unit from the snapshot `field` gives for it, stacked into its copies when it is a target. */
export async function referenceUnit(
  unit: ReferenceSpec,
  field: (faction: string, unit: string, models?: number) => Promise<CombatantSnapshot | null>,
): Promise<ReferenceUnit | null> {
  const snapshot = await field(unit.faction, unit.unit, unit.models)
  if (!snapshot) return null
  if (unit.copies) return referenceTarget(snapshot, unit.copies)
  const wounds = unitTotal(snapshot, 'wounds')
  return wounds === null ? null : { snapshot, wounds, ...(unit.turn ? { turn: unit.turn } : {}) }
}

/**
 * A resolved matchup with the phases the simulator refused before resolving anything, such as a weapon whose
 * profile it cannot read; those come back without an answer rather than with an error.
 */
type Attack = { answer: CombatAnswer; refused: Record<'ranged' | 'melee', boolean> }

const NO_CHOICES = { preferences: {}, excluded: { ranged: [], melee: [] }, allocation: [] }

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

/** The rules a unit's measures apply, leave off and cannot model, with only its passive rules switched on. */
const ruleRecordOf = (projection: CombatProjection) => {
  const selection = passiveRules(projection)
  return combatRuleRecord([projection.rules, ...projection.companions.map((member) => member.rules)], selection.choices)
}

/** A pick that chose nothing, which grades as its datasheet's default loadout. */
const isEmpty = (record: object | undefined) => !record || !Object.keys(record).length
const choseNothing = (pick: RosterPick) => !pick.vs && !pick.models && !pick.floor && isEmpty(pick.choices) && isEmpty(pick.spreads)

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

const numberIn = (names: readonly string[], pattern: RegExp) => Math.max(0, ...names.map((name) => Number(pattern.exec(name)?.[1] ?? 0)))

/**
 * How many of the target one unit's shooting, fighting, or shooting then fighting removes in a turn (`best`), and its
 * shooting alone: its expected damage to the stacked reference over one copy's wounds, so a unit that takes two Rhinos
 * counts 2. The grades count the fighting it adds by its chance to charge.
 *
 * A phase the simulator refuses could have done more, so a shortfall beside a refusal is not calculated rather than a guess.
 */
function removed({ answer, refused }: Attack, wounds: number): { best: number | null; shooting: number | null } {
  const phases = [answer.ranged, answer.melee, answer.combined]
  const share = Math.max(0, ...phases.map((phase) => phase?.result?.meanDamage ?? 0)) / wounds
  const best = share < 1 && (refused.ranged || refused.melee || phases.some((phase) => phase?.error && !phase.result)) ? null : share
  // A shooting phase refused or failed leaves the split unknown, which the grades read as all shooting, as before the split.
  const unknown = refused.ranged || Boolean(answer.ranged?.error && !answer.ranged.result)
  const shooting = best === null || unknown ? null : Math.min(best, (answer.ranged?.result?.meanDamage ?? 0) / wounds)
  return { best, shooting }
}

/**
 * The share of the unit's wounds two of the attacker's turns take on average, net of the recovery between them; null
 * when a phase of the attacker's turn is refused or the two turns cannot be calculated.
 */
function lost({ answer, refused, turn }: Attack & { turn: readonly CombatPhase[] }, wounds: number): number | null {
  if (turn.some((phase) => refused[phase]) || !answer.sustained?.result) return null
  return wounds ? Math.min(1, answer.sustained.result.meanDamage / wounds) : 1
}

/** The share of a unit's wounds the reference attackers' two turns take on average, or null when one cannot be calculated. */
function sustainedLossOf(snapshot: CombatantSnapshot, attacks: readonly (Attack & { turn: readonly CombatPhase[] })[]) {
  const wounds = unitTotal(snapshot, 'wounds')
  const losses = wounds === null ? [] : attacks.map((answer) => lost(answer, wounds))
  return losses.length && !losses.includes(null) ? losses.reduce<number>((total, loss) => total + loss!, 0) / losses.length : null
}

/** Two turns of each reference attacker against a unit: the requests, one per attacker. */
type Defence = { snapshot: CombatantSnapshot; asks: number[] }

const unitName = (projection: CombatProjection) =>
  [projection.selected.name, ...projection.companions.map((member) => member.selected.name)].join(' + ')

/**
 * The words of the profiles an entry's catalogue tree prints, by the VS Data record each stands for. A VS pick's sheet
 * prints its abilities with none (`vsOnlySheet`), and a fixed Advance is still read from the catalogue's words
 * (`CATALOGUE_FIELDS`), as the Translocation Shroud's 6″. An entry with no tree has none.
 */
function treeWordsByRecord(loaded: LoadedCatalogue, catalogueId: string, entryId: string): ReadonlyMap<string, string> {
  const words = new Map<string, string>()
  const printed = loaded.index.definitions.has(entryId) ? datasheetIn(loaded, catalogueId, entryId) : null
  for (const ability of printed?.abilities ?? []) {
    if (!ability.description) continue
    for (const id of [ability.id, ...(ability.mergedIds ?? [])]) {
      const record = vsDataAbilityIdOf(loaded, catalogueId, entryId, id)
      if (record && !words.has(record)) words.set(record, ability.description)
    }
  }
  return words
}

/** The recovery rules a unit applies between the two turns, by name, and their effects. */
type Recovery = { names: string[]; effects: CombatRecovery[] }

/**
 * The recovery a unit applies between the two turns: its own and its leaders' rules, one copy each as `rosterCombatant`
 * offers them, and only the first once-per-battle resurrection, as a player resurrects at most one unit a turn and the
 * only gap is where it is spent. Nearby units' auras are off, as their rules are.
 */
function recoveryOf(projection: CombatProjection): Recovery {
  let resurrects = false
  const rules = projection.recovery.rules
    .filter((rule) => rule.active)
    .flatMap((rule) => {
      const effects = rule.recovery.filter((effect) => {
        if (!('heals' in effect) || !effect.oncePerBattle) return true
        if (resurrects) return false
        return (resurrects = true)
      })
      return effects.length ? [{ name: rule.name, effects }] : []
    })
  return { names: [...new Set(rules.map((rule) => rule.name))], effects: rules.flatMap((rule) => rule.effects) }
}

/** The rules record with the recovery rules the two turns applied moved to applied, as the simulator models them now. */
function withRecoveryApplied(record: CombatRuleRecord, recovery: readonly string[]): CombatRuleRecord {
  if (!recovery.length) return record
  const named = (entry: string) => recovery.some((name) => entry === name || entry.startsWith(`${name} (`))
  return {
    applied: [...new Set([...record.applied, ...recovery])],
    off: record.off.filter((entry) => !named(entry)),
    unsupported: record.unsupported.filter((entry) => !named(entry)),
  }
}

const SLICE_MS = 20

/** Hands the event loop back once a slice has run, so measuring a large list holds the server's other requests for one unit at most. */
function slices() {
  let since = performance.now()
  return async () => {
    if (performance.now() - since < SLICE_MS) return
    await new Promise((resolve) => setTimeout(resolve, 0))
    since = performance.now()
  }
}

/**
 * The facts the grades are read from, one entry per unit the list forms.
 *
 * `calculate` resolves each matchup; the server sends them to its shared workers and a script may resolve
 * them in place, so a list measured either way gets the same answer.
 */
export async function measureRosterUnits({
  loaded,
  rules,
  data,
  references,
  calculate,
  attachedShares = false,
  price = calculateRosterPrice(data, loaded, rules),
}: {
  loaded: LoadedCatalogue
  rules: LoadedRules | null
  data: PriceInput
  references: GradeReferences
  calculate: (requests: ReturnType<ReturnType<typeof combatMatchup>['request']>[]) => Promise<CombatAnswer[]>
  /** Also measure each unit without each unit attached to it, which costs a set of target matchups per attachment. */
  attachedShares?: boolean
  price?: ReturnType<typeof calculateRosterPrice>
}): Promise<GradedUnit[]> {
  const priced = new Map((price?.units ?? []).map((unit) => [unit.key, unit]))
  const picks = data.units.map((pick) => ({ catalogueId: data.catalogueId, ...pick }))
  // Deep Strike, Infiltrators and Scouts need every model in the unit, so they come from the units the list forms.
  const deployment = new Map(
    attachedUnitList(
      picks.map((pick, key) => ({
        key,
        attachedTo: pick.attachedTo ?? undefined,
        formationOptions: priced.get(key)?.formationOptions ?? [],
        prebattleRules: priced.get(key)?.prebattleRules ?? [],
      })),
    ).map((unit) => [unit.host.key, unit]),
  )
  // Filtered to the Detachments the list buys once, so each unit's projection reuses the selections prepared from it.
  const fielded = foughtList(loaded, { catalogueId: data.catalogueId, detachmentIds: data.detachmentIds, picks })
  const project = fielding(loaded, rules, fielded)
  const vsDefinitions = vsDefinitionsOf(loaded)
  // The movement the bought Detachments' rules allow some units, by each rule's VS Data ID. A rule's unscoped
  // `roster.movement` names no units it reaches, and a Detachment's rule may reach only some of the army, so only the
  // movement VS Data scopes to keywords is read here.
  const detachmentMovement = fielded.detachmentIds.flatMap((id) =>
    (vsDetachmentRules(loaded, fielded.catalogueId, id) ?? []).flatMap(({ facts }) => facts?.scopedMovementTools ?? []),
  )
  const freeWargearChanges = freeWargearChangesIn(loaded, rules, fielded)
  // What each free option a member leaves off would change, from the unit fielded again with it taken.
  const leftOutBy = (pickIndex: number, measured: CombatantSnapshot): WargearLeftOut[] => {
    const unit = priced.get(pickIndex)
    if (!unit) return []
    // An option some models take still leaves the rest to take it.
    const open = new Set(freeWargear(unit, vsDefinitions).filter((option) => option.count < option.max))
    return unit.choices.flatMap((choice) =>
      choice.options.flatMap((option) => {
        if (!open.has(option)) return []
        const changes = freeWargearChanges(unit, choice, option, measured)
        return changes?.length ? [{ wargear: option.name, changes: changes.map(({ change }) => change) }] : []
      }),
    )
  }
  const pause = slices()
  const prepared = rosterDatasheetSelections(loaded, fielded)
  const cache = rosterProjectionCache()
  const hosts: {
    projection: CombatProjection
    pickIndex: number
    snapshot: CombatantSnapshot
    without: { name: string; snapshot: CombatantSnapshot; recovery: Recovery }[]
    recovery: Recovery
    points: number
    wargearLeftOut: WargearLeftOut[]
  }[] = []
  for (const [pickIndex] of picks.entries()) {
    await pause()
    if (attachmentHost(picks, pickIndex) !== pickIndex) continue
    const projection = project(picks, pickIndex, prepared, cache)
    if (!projection) continue
    const members = [pickIndex, ...projection.companions.map((member) => member.pickIndex)]
    // What the unit does with each attached unit left to stand alone, so a leader's or support unit's part in its damage shows.
    const without = (attachedShares ? projection.companions : []).flatMap((member) => {
      const alone = project(
        picks.map((pick, at) => (at === member.pickIndex ? { ...pick, attachedTo: undefined } : pick)),
        pickIndex,
      )
      return alone ? [{ name: member.selected.name, snapshot: defaultSnapshot(alone), recovery: recoveryOf(alone) }] : []
    })
    const snapshot = defaultSnapshot(projection)
    hosts.push({
      projection,
      pickIndex,
      snapshot,
      without,
      recovery: recoveryOf(projection),
      points: members.reduce((total, index) => total + (priced.get(index)?.points ?? 0), 0),
      wargearLeftOut: members.flatMap((member) => leftOutBy(member, snapshot)),
    })
  }
  const targets = gradedTargets(data.limit).flatMap((target) => {
    const reference = references.targets[target.key]
    return reference ? [{ key: target.key, ...reference }] : []
  })
  // Identical units share the same plan and exact answer, including the trials used to pick weapons.
  const snapshotIds = new WeakMap<CombatantSnapshot, number>()
  const snapshots = new Map<string, number>()
  const snapshotId = (snapshot: CombatantSnapshot) =>
    remember(snapshotIds, snapshot, () => remember(snapshots, JSON.stringify(snapshot), () => snapshots.size))
  const planned = new Map<string, number>()
  const matchups: ReturnType<typeof combatMatchup>[] = []
  const plan = async (attacker: CombatantSnapshot, defender: CombatantSnapshot) => {
    await pause()
    const key = `${snapshotId(attacker)}:${snapshotId(defender)}`
    let index = planned.get(key)
    if (index === undefined) {
      const preferences = await strongestWeaponPreferences(attacker, defender, NO_CHOICES, {}, calculate)
      index = matchups.length
      matchups.push(combatMatchup(attacker, defender, { ...NO_CHOICES, preferences }))
      planned.set(key, index)
    }
    return index
  }
  // Each request once: a matchup's phases, or two turns of it with a given recovery between them.
  const requests: { matchup: number; request: CombatRequest; turn: readonly CombatPhase[] }[] = []
  const asked = new Map<string, number>()
  const ask = (matchup: number, turns?: { turn: readonly CombatPhase[]; recovery: CombatRecovery[] }) =>
    remember(asked, `${matchup}:${JSON.stringify(turns ?? null)}`, () => {
      const request = turns ? matchups[matchup]!.sustainedRequest({}, [...turns.turn], turns.recovery) : matchups[matchup]!.request({})
      return requests.push({ matchup, request, turn: turns?.turn ?? [] }) - 1
    })
  const damageOf = async (snapshot: CombatantSnapshot) => {
    const asks = []
    for (const target of targets) asks.push(ask(await plan(snapshot, target.snapshot)))
    return asks
  }
  /** Two turns of each reference attacker against `snapshot`, with `recovery` between them. */
  const twoTurns = async (snapshot: CombatantSnapshot, recovery: CombatRecovery[]): Promise<Defence> => {
    const asks = []
    for (const attacker of references.attackers)
      asks.push(ask(await plan(attacker.snapshot, snapshot), { turn: attacker.turn ?? ['ranged'], recovery }))
    return { snapshot, asks }
  }
  const runs: {
    damage: number[]
    defence: Defence
    unrecovered: Defence | null
    auras: { key: string; source: string; rule: string; defence: Defence }[]
    without: { damage: number[]; defence: Defence }[]
  }[] = []
  for (const host of hosts) {
    const { effects } = host.recovery
    runs.push({
      damage: await damageOf(host.snapshot),
      defence: await twoTurns(host.snapshot, effects),
      // Recovery off, so what it gives back shows.
      unrecovered: effects.length ? await twoTurns(host.snapshot, []) : null,
      // Each nearby unit's aura that adds to the unit's recovery, measured on top of its own.
      auras: await Promise.all(
        host.projection.recovery.rules
          .filter((rule) => rule.scope === 'nearby')
          .map(async (rule) => ({
            key: JSON.stringify([rule.source, rule.name]),
            source: rule.source,
            rule: rule.name,
            defence: await twoTurns(host.snapshot, [...effects, ...rule.recovery]),
          })),
      ),
      without: await Promise.all(
        host.without.map(async (alone) => ({
          damage: await damageOf(alone.snapshot),
          defence: await twoTurns(alone.snapshot, alone.recovery.effects),
        })),
      ),
    })
  }
  const resolved = await calculate(requests.map(({ request }) => request))
  const attack = (at: number): Attack => {
    const matchup = matchups[requests[at]!.matchup]!
    const refusedPhase = (phase: CombatPhase) => Boolean(matchup.target?.error || matchup.plans[phase]?.errors.length)
    return { answer: resolved[at]!, refused: { ranged: refusedPhase('ranged'), melee: refusedPhase('melee') } }
  }
  const removedFrom = (asks: readonly number[]) => {
    const removes: Partial<Record<ReferenceTargetKey, number | null>> = {}
    const shooting: Partial<Record<ReferenceTargetKey, number | null>> = {}
    for (const target of gradedTargets(data.limit)) {
      const at = targets.findIndex((built) => built.key === target.key)
      // A reference unit the data cannot field leaves its row uncalculated for every unit.
      const share = at === -1 ? { best: null, shooting: null } : removed(attack(asks[at]!), targets[at]!.wounds)
      removes[target.key] = share.best
      shooting[target.key] = share.shooting
    }
    return { removes, shooting }
  }
  const losses = new Map<Defence, number | null>()
  const lossOf = (defence: Defence) =>
    remember(losses, defence, () =>
      sustainedLossOf(
        defence.snapshot,
        defence.asks.map((at) => ({ ...attack(at), turn: requests[at]!.turn })),
      ),
    )
  // A nearby unit's aura serves the units it saves the most points of, one for each unit in the list that brings it, as
  // several copies of an aura apply to a unit once (22.01); a unit stands beside one such unit at most.
  const membersOf = (host: (typeof hosts)[number]) => [
    host.projection.selected,
    ...host.projection.companions.map((member) => member.selected),
  ]
  const served = new Map<number, { source: string; rule: string; base: number; withAura: number }>()
  const supports = new Map<number, string[]>()
  for (const key of new Set(runs.flatMap((run) => run.auras.map((aura) => aura.key)))) {
    const [source] = JSON.parse(key) as [string, string]
    const suppliers = hosts.flatMap((host, at) => membersOf(host).flatMap((member) => (member.name === source ? [at] : [])))
    const gains = runs
      .flatMap((run, at) => {
        const aura = run.auras.find((candidate) => candidate.key === key)
        const [base, withAura] = [lossOf(run.defence), aura && lossOf(aura.defence)]
        if (!aura || served.has(at) || base === null || withAura === null || withAura === undefined || withAura >= base) return []
        return [{ at, aura, base, withAura, gain: hosts[at]!.points * (base - withAura) }]
      })
      .toSorted((left, right) => right.gain - left.gain)
      .slice(0, suppliers.length)
    gains.forEach(({ at, aura, base, withAura }, index) => {
      const supplier = suppliers[index]!
      served.set(at, { source: aura.source, rule: aura.rule, base, withAura })
      supports.set(supplier, [...(supports.get(supplier) ?? []), unitName(hosts[at]!.projection)])
    })
  }
  return hosts.map((host, hostIndex) => {
    const run = runs[hostIndex]!
    const { removes, shooting } = removedFrom(run.damage)
    const without = host.without.map((alone, index) => ({
      name: alone.name,
      removes: removedFrom(run.without[index]!.damage).removes,
      sustainedLoss: lossOf(run.without[index]!.defence),
    }))
    const aura = served.get(hostIndex)
    const recovery = [...host.recovery.names, ...(aura ? [aura.rule] : [])]
    const formed = deployment.get(host.pickIndex)
    const members = [
      { pickIndex: host.pickIndex, sheet: host.projection.selected },
      ...host.projection.companions.map((member) => ({ pickIndex: member.pickIndex, sheet: member.selected })),
    ]
    const abilities = members.map(({ sheet }) =>
      sheet.abilities.filter((ability) => ability.kind === 'core').map((ability) => ability.name),
    )
    // VS Data's Scouts distance where it reads the datasheet's core abilities, else the longest its core abilities give,
    // a granted one's as VS Data types it, else as its name gives it.
    const scoutsMoves = members.map(({ pickIndex, sheet }) => {
      const pick = picks[pickIndex]!
      const recorded = vsCoreAbilitiesOf(loaded, pick.catalogueId ?? data.catalogueId, pick.entryId)?.find(
        (ability) => ability.ability === 'scouts' && !ability.models,
      )
      if (recorded?.ability === 'scouts') return recorded.inches
      return Math.max(
        0,
        ...sheet.abilities
          .filter((ability) => ability.kind === 'core')
          .map(({ name, core }) => (!core ? numberIn([name], /^Scouts (\d+)/i) : core.ability === 'scouts' ? core.inches : 0)),
      )
    })
    const scouts = formed?.prebattleRules.includes('scouts') ? Math.min(...scoutsMoves.filter(Boolean)) : 0
    // An Enhancement such as the Cursed Circlet moves its bearer's unit as its abilities do.
    // An ability's own VS Data record says what it adds and how it moves the unit; its words only where it is no record,
    // and for a fixed Advance, which no record types. A VS sheet's ability prints none, so it is read by the words of its
    // tree's profile for the same record (`treeWordsByRecord`).
    const readings: (ReturnType<typeof gradeReadingsIn> & { chargeBonus?: number })[] = members.flatMap(({ pickIndex, sheet }) => {
      const pick = picks[pickIndex]!
      let tree: ReadonlyMap<string, string> | undefined
      const treeWords = () => (tree ??= treeWordsByRecord(loaded, pick.catalogueId ?? data.catalogueId, pick.entryId))
      return [...sheet.abilities, ...(sheet.enhancements ?? [])].map((ability) => {
        const words = ability.description ?? (ability.vsDataId ? treeWords().get(ability.vsDataId) : undefined)
        const worded = gradeReadingsIn(words ?? '', loaded.index.textFacts)
        const recorded = abilityRecordFacts(loaded, ability, sheet.id)
        if (!recorded) return worded
        return {
          unitGeneration: recorded.unitGeneration ?? [],
          movementTools: recorded.movementTools ?? [],
          ...(worded.fixedAdvance ? { fixedAdvance: worded.fixedAdvance } : {}),
          ...(recorded.chargeBonus ? { chargeBonus: recorded.chargeBonus } : {}),
        }
      })
    })
    // A unit only VS picks make also moves and adds units by every ability it holds, by VS Data's facts for each, as a
    // Watch Master's Strategic Knowledge the catalogue prints no profile for.
    const definitions = host.projection.vsOnly ? vsDefinitionsOf(loaded) : null
    if (definitions)
      for (const { pickIndex } of members) {
        const picked = prepared.vsUnits[pickIndex]?.unit
        for (const ability of picked ? vsHeldAbilities(definitions, picked) : []) {
          const facts = vsRecordFactsOf(loaded, `ability:${ability}`)
          if (facts)
            readings.push({
              unitGeneration: facts.unitGeneration ?? [],
              movementTools: facts.movementTools ?? [],
              ...(facts.chargeBonus ? { chargeBonus: facts.chargeBonus } : {}),
            })
        }
      }
    // An attached unit holds the keywords of all its members, as a combat rule's target reads them.
    const unitKeywords = members.flatMap(({ sheet }) => sheet.keywords)
    const reached = detachmentMovement.filter(({ recipients }) =>
      recipients.some((selector) => matchesKeywordSelector(selector, unitKeywords)),
    )
    if (reached.length) readings.push({ unitGeneration: [], movementTools: reached.map(({ tool }) => tool) })
    const moveFrom = unitMoveFrom(host.snapshot)
    const movementTools = [...new Set(readings.flatMap((reading) => reading.movementTools))]
    const models = host.snapshot.models + (host.snapshot.companions ?? []).reduce((total, member) => total + member.models, 0)
    // A rule fixing one model's Advance moves a unit only when that model is the whole unit, and a leader's only while it
    // leads, which a unit of one member never is.
    const fixedAdvances = readings.flatMap(({ fixedAdvance }) =>
      fixedAdvance && (fixedAdvance.of === 'model' ? models === 1 : !fixedAdvance.leading || members.length > 1)
        ? [fixedAdvance.inches]
        : [],
    )
    const entries = members.map(({ pickIndex, sheet }): GradedEntry => {
      const unit = priced.get(pickIndex)
      return {
        entry: pickIndex + 1,
        name: unit?.name ?? sheet.name,
        wargear: (unit?.wargear ?? []).map(({ name, count }) => (count > 1 ? `${count}× ${name}` : name)),
        ...(choseNothing(picks[pickIndex]!) ? { defaultLoadout: true as const } : {}),
      }
    })
    return {
      name: unitName(host.projection),
      points: host.points,
      models,
      transport: host.projection.selected.keywords.some((keyword) => keyword.toLowerCase() === 'transport'),
      move: unitMove(host.snapshot),
      objectiveControl: unitTotal(host.snapshot, 'objective-control'),
      deepStrike: Boolean(formed?.formationOptions.includes('deep-strike')),
      infiltrators: Boolean(formed?.prebattleRules.includes('infiltrators')),
      scouts: Number.isFinite(scouts) ? scouts : 0,
      // The most any of its abilities always adds to its charge rolls, by VS Data's record of each, else by a core ability's
      // name. The largest counts, not their sum, since an all-VS unit reads a held ability by its profile and its record.
      chargeBonus: Math.max(numberIn(abilities.flat(), /\+(\d+) to charge/i), ...readings.map((reading) => reading.chargeBonus ?? 0)),
      removes,
      shooting,
      ...(without.length ? { without } : {}),
      // An all-VS unit reads a held ability both by its profile and by its record, so it keeps each added unit once; any
      // other unit reads as it did.
      unitGeneration: definitions
        ? uniqueBy(
            readings.flatMap((reading) => reading.unitGeneration),
            (spawn) => JSON.stringify(spawn),
          )
        : readings.flatMap((reading) => reading.unitGeneration),
      movementTools,
      ...(movementTools.includes(ADVANCE_AND_CHARGE) ? { advanceAndCharge: true } : {}),
      ...(fixedAdvances.length ? { fixedAdvance: Math.max(...fixedAdvances) } : {}),
      sustainedLoss: aura ? aura.withAura : lossOf(run.defence),
      ...(run.unrecovered ? { unrecoveredLoss: lossOf(run.unrecovered) } : {}),
      ...(recovery.length ? { recovery } : {}),
      ...(aura ? { supportedBy: [{ name: aura.source, rule: aura.rule, sustainedLoss: aura.base }] } : {}),
      ...(supports.has(hostIndex) ? { supports: supports.get(hostIndex)! } : {}),
      rules: withRecoveryApplied(ruleRecordOf(host.projection), recovery),
      ...(moveFrom ? { moveFrom } : {}),
      entries,
      ...(host.wargearLeftOut.length ? { wargearLeftOut: host.wargearLeftOut } : {}),
    }
  })
}
