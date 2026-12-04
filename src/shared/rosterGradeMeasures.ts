import type { PriceInput } from '../contracts/schemas'
import { attachedUnitList, attachmentHost } from '../core/attachedUnits'
import { remember, uniqueBy } from '../core/collections'
import { combatMatchup, strongestWeaponPreferences, type CombatAnswer, type CombatantSnapshot } from '../core/combatMatchup'
import { combatRuleRecord, combatRuleSelections } from '../core/combatRules'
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
import { vsRecordFactsOf } from './vsDataLegality'
import { vsHeldAbilities } from '../core/vsDataRoster'

export type CombatProjection = NonNullable<ReturnType<typeof rosterCombatant>>
/** A reference unit every list is measured against, with its total wounds. */
export type ReferenceUnit = { snapshot: CombatantSnapshot; wounds: number }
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
type ReferenceSpec = { faction: string; unit: string; models?: number; copies?: number }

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
  return wounds === null ? null : { snapshot, wounds }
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

/** Every model's characteristic, summed over the unit and everything attached to it. */
export function unitTotal(snapshot: CombatantSnapshot, kind: 'wounds' | 'objective-control'): number | null {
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

/** The share of the unit's wounds a turn of the attacker's shooting takes on average; null when it cannot be calculated. */
function lost({ answer, refused }: Attack, wounds: number): number | null {
  if (refused.ranged || (answer.ranged?.error && !answer.ranged.result)) return null
  return wounds ? Math.min(1, (answer.ranged?.result?.meanDamage ?? 0) / wounds) : 1
}

/** The share of a unit's wounds the reference attackers' volleys take on average, or null when one cannot be calculated. */
function volleyLossOf(snapshot: CombatantSnapshot, volleys: readonly Attack[]) {
  const wounds = unitTotal(snapshot, 'wounds')
  const losses = wounds === null ? [] : volleys.map((answer) => lost(answer, wounds))
  return losses.length && !losses.includes(null) ? losses.reduce<number>((total, loss) => total + loss!, 0) / losses.length : null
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
  const hosts = []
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
      return alone ? [{ name: member.selected.name, snapshot: defaultSnapshot(alone) }] : []
    })
    const snapshot = defaultSnapshot(projection)
    hosts.push({
      projection,
      pickIndex,
      snapshot,
      without,
      points: members.reduce((total, index) => total + (priced.get(index)?.points ?? 0), 0),
      wargearLeftOut: members.flatMap((member) => leftOutBy(member, snapshot)),
    })
  }
  const targets = gradedTargets(data.limit).flatMap((target) => {
    const reference = references.targets[target.key]
    return reference ? [{ key: target.key, ...reference }] : []
  })
  const pairs = hosts.flatMap((host) => [
    ...targets.map((target) => [host.snapshot, target.snapshot] as const),
    ...references.attackers.map((attacker) => [attacker.snapshot, host.snapshot] as const),
    ...host.without.flatMap((alone) => [
      ...targets.map((target) => [alone.snapshot, target.snapshot] as const),
      ...references.attackers.map((attacker) => [attacker.snapshot, alone.snapshot] as const),
    ]),
  ])
  // Identical units share the same plan and exact answer, including the trials used to pick weapons.
  const snapshotIds = new WeakMap<CombatantSnapshot, number>()
  const snapshots = new Map<string, number>()
  const snapshotId = (snapshot: CombatantSnapshot) =>
    remember(snapshotIds, snapshot, () => remember(snapshots, JSON.stringify(snapshot), () => snapshots.size))
  const planned = new Map<string, number>()
  const matchups: ReturnType<typeof combatMatchup>[] = []
  const pairIndices: number[] = []
  for (const [attacker, defender] of pairs) {
    await pause()
    const key = `${snapshotId(attacker)}:${snapshotId(defender)}`
    let index = planned.get(key)
    if (index === undefined) {
      const preferences = await strongestWeaponPreferences(attacker, defender, NO_CHOICES, {}, calculate)
      index = matchups.length
      matchups.push(combatMatchup(attacker, defender, { ...NO_CHOICES, preferences }))
      planned.set(key, index)
    }
    pairIndices.push(index)
  }
  const resolved = await calculate(matchups.map((matchup) => matchup.request({})))
  const answers: Attack[] = pairIndices.map((index) => {
    const matchup = matchups[index]!
    const refusedPhase = (phase: 'ranged' | 'melee') => Boolean(matchup.target?.error || matchup.plans[phase]?.errors.length)
    return { answer: resolved[index]!, refused: { ranged: refusedPhase('ranged'), melee: refusedPhase('melee') } }
  })
  const removedFrom = (answered: readonly Attack[]) => {
    const removes: Partial<Record<ReferenceTargetKey, number | null>> = {}
    const shooting: Partial<Record<ReferenceTargetKey, number | null>> = {}
    for (const target of gradedTargets(data.limit)) {
      const at = targets.findIndex((built) => built.key === target.key)
      // A reference unit the data cannot field leaves its row uncalculated for every unit.
      const share = at === -1 ? { best: null, shooting: null } : removed(answered[at]!, targets[at]!.wounds)
      removes[target.key] = share.best
      shooting[target.key] = share.shooting
    }
    return { removes, shooting }
  }
  let offset = 0
  return hosts.map((host) => {
    const answered = answers.slice(offset, (offset += targets.length + references.attackers.length))
    const { removes, shooting } = removedFrom(answered)
    const without = host.without.map((alone) => {
      const answeredAlone = answers.slice(offset, (offset += targets.length + references.attackers.length))
      return {
        name: alone.name,
        removes: removedFrom(answeredAlone).removes,
        volleyLoss: volleyLossOf(alone.snapshot, answeredAlone.slice(targets.length)),
      }
    })
    const formed = deployment.get(host.pickIndex)
    const members = [
      { pickIndex: host.pickIndex, sheet: host.projection.selected },
      ...host.projection.companions.map((member) => ({ pickIndex: member.pickIndex, sheet: member.selected })),
    ]
    const abilities = members.map(({ sheet }) =>
      sheet.abilities.filter((ability) => ability.kind === 'core').map((ability) => ability.name),
    )
    // VS Data's Scouts distance where it reads the datasheet's core abilities, else the one its name gives.
    const scoutsMoves = members.map(({ pickIndex }, at) => {
      const pick = picks[pickIndex]!
      const recorded = vsCoreAbilitiesOf(loaded, pick.catalogueId ?? data.catalogueId, pick.entryId)?.find(
        (ability) => ability.ability === 'scouts' && !ability.models,
      )
      return recorded?.ability === 'scouts' ? recorded.inches : numberIn(abilities[at]!, /^Scouts (\d+)/i)
    })
    const scouts = formed?.prebattleRules.includes('scouts') ? Math.min(...scoutsMoves.filter(Boolean)) : 0
    // An Enhancement such as the Cursed Circlet moves its bearer's unit as its abilities do.
    const readings = members.flatMap(({ sheet }) =>
      [...sheet.abilities, ...(sheet.enhancements ?? [])].map((ability) =>
        gradeReadingsIn(ability.description ?? '', loaded.index.textFacts),
      ),
    )
    // A unit only VS picks make also moves and adds units by every ability it holds, by VS Data's facts for each, as a
    // Watch Master's Strategic Knowledge the catalogue prints no profile for.
    const definitions = host.projection.vsOnly ? vsDefinitionsOf(loaded) : null
    if (definitions)
      for (const { pickIndex } of members) {
        const picked = prepared.vsUnits[pickIndex]?.unit
        for (const ability of picked ? vsHeldAbilities(definitions, picked) : []) {
          const facts = vsRecordFactsOf(loaded, `ability:${ability}`)
          if (facts) readings.push({ unitGeneration: facts.unitGeneration ?? [], movementTools: facts.movementTools ?? [] })
        }
      }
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
      name: [host.projection.selected.name, ...host.projection.companions.map((member) => member.selected.name)].join(' + '),
      points: host.points,
      models,
      transport: host.projection.selected.keywords.some((keyword) => keyword.toLowerCase() === 'transport'),
      move: unitMove(host.snapshot),
      objectiveControl: unitTotal(host.snapshot, 'objective-control'),
      deepStrike: Boolean(formed?.formationOptions.includes('deep-strike')),
      infiltrators: Boolean(formed?.prebattleRules.includes('infiltrators')),
      scouts: Number.isFinite(scouts) ? scouts : 0,
      chargeBonus: numberIn(abilities.flat(), /\+(\d+) to charge/i),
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
      volleyLoss: volleyLossOf(host.snapshot, answered.slice(targets.length)),
      rules: ruleRecordOf(host.projection),
      ...(moveFrom ? { moveFrom } : {}),
      entries,
      ...(host.wargearLeftOut.length ? { wargearLeftOut: host.wargearLeftOut } : {}),
    }
  })
}
