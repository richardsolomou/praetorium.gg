import {
  COMBAT_PHASES,
  DEFAULT_COMBAT_OPTIONS,
  calculateCombat,
  calculateCombatSequence,
  calculateCombatSteps,
  bestReroll,
  hitRollNeeded,
  type CombatAfterLosses,
  type CombatInput,
  type CombatOptions,
  type CombatResult,
  type CombatPhase,
  type CombatTargetGroup,
  type CombatWorkBudget,
} from './combat'
import { uniqueBy } from './collections'
import {
  adjustCombatTarget,
  combineAttackAdjustments,
  combineWeaponAdjustments,
  type CombatAdjustments,
  type WeaponAdjustment,
} from './combatAdjustments'
import { compareOrders, compareOutcomes, EXHAUSTIVE_SEQUENCE, insertions, permutations, type LoadoutSides } from './combatLoadouts'
import { SHOOTING_TYPE_KEY, type CombatWeaponChoice } from './combatProfiles'
import { combatTextKey } from './combatRuleCompiler'
import { combatRuleOptions, ruleInSequence, snapShootingRoll, withMemberAttacks } from './combatRules'
import { combatAttackInput, combatAttacks, sequenceKey, sequencePreference, withoutAttackOrder } from './combatScenario'
import { combatUnitKeywords, combatUnitSequenceError, combatUnitTarget, type CombatMember } from './combatUnit'

export type CombatantSnapshot = CombatMember & { ruleChoices?: Readonly<Record<string, number>> }
type CombatMatchupChoices = {
  preferences: Readonly<Record<string, string>>
  excluded: Readonly<Record<CombatPhase, readonly string[]>>
  /** Defence-group labels the player moved earlier in the allocation order. */
  allocation: readonly string[]
}
/** A matchup that leaves every weapon in. */
export const noExclusions = (): Record<CombatPhase, string[]> => ({ ranged: [], melee: [] })
export type CombatRequest = Record<CombatPhase, CombatInput | null> & {
  sequenceError?: string
  /** The melee attacks once shooting destroys members whose defences the rest of the unit shared. */
  meleeAfterLosses?: CombatAfterLosses[]
  /**
   * The phases shooting carries into melee, where a rule used in one phase of the battle (`usedIn`) holds in that phase
   * alone; else `ranged`, `melee` and `meleeAfterLosses` as each phase alone resolves them.
   */
  sequence?: { ranged: CombatInput; melee: CombatInput; meleeAfterLosses?: CombatAfterLosses[] }
  /**
   * Several attackers' attacks on one defender in order, each against what the earlier ones leave, as
   * `calculateCombatSteps` takes them (`focusFireSteps`). Such a request is answered with them alone.
   */
  steps?: { inputs: CombatInput[]; afterLosses: (CombatAfterLosses[] | undefined)[] }
  /** Answers each phase alone with what every weapon does in it (`CombatResult.breakdown`). */
  breakdown?: boolean
}
type CombatPhaseAnswer = { result?: CombatResult; error?: string } | null
export type CombatAnswer = Record<CombatPhase, CombatPhaseAnswer> & {
  combined?: CombatPhaseAnswer
  steps?: ReturnType<typeof calculateCombatSteps>
}

/**
 * How one unit's attacks meet another: the defender's allocation order, both units' rule options, and the
 * calculation each phase makes once a set of situational adjustments is layered over them.
 */
export function combatMatchup(attacker: CombatantSnapshot | null, defender: CombatantSnapshot | null, choices: CombatMatchupChoices) {
  const { matchup, afterLosses, afterLossesIn } = phasesWithLosses(attacker, defender, choices)
  // A rule used in one phase of the battle, as a once-per-battle save, holds in that phase alone once shooting leads into melee.
  const sequenced =
    usedInOnePhase(attacker) || usedInOnePhase(defender) ? phasesWithLosses(inSequence(attacker), inSequence(defender), choices) : null
  const sequenceIn = (adjustments: CombatAdjustments): CombatRequest['sequence'] => {
    if (!sequenced) return undefined
    const ranged = sequenced.matchup.scenario('ranged', adjustments)
    const melee = sequenced.matchup.scenario('melee', adjustments)
    if (!ranged || !melee) return undefined
    const meleeAfterLosses = sequenced.afterLossesIn('melee', adjustments)
    return { ranged, melee, ...(meleeAfterLosses.length ? { meleeAfterLosses } : {}) }
  }
  /** Both phases, with the melee attacks for each set of members shooting can destroy first. */
  const request = (adjustments: CombatAdjustments): CombatRequest => {
    const meleeAfterLosses = afterLossesIn('melee', adjustments)
    const sequence = sequenceIn(adjustments)
    return {
      ranged: matchup.scenario('ranged', adjustments),
      melee: matchup.scenario('melee', adjustments),
      sequenceError: matchup.sequenceError,
      ...(meleeAfterLosses.length ? { meleeAfterLosses } : {}),
      ...(sequence ? { sequence } : {}),
    }
  }
  return {
    ...matchup,
    afterLosses,
    /** The matchup as a shoot-then-fight sequence applies its rules (`ruleInSequence`), where a rule is used in one phase. */
    sequenced: sequenced && { ...sequenced.matchup, afterLosses: sequenced.afterLosses },
    request,
  }
}

type MatchupSides = ReturnType<typeof phaseMatchup> & { afterLosses: { units: string[]; matchup: ReturnType<typeof phaseMatchup> }[] }

/**
 * The matchup's sides as a loadout search scores them against the defender's `keywords`, with the sides of the
 * sequence (`sequenced`) for a combined search where a rule is used in one phase.
 */
export function loadoutSides(
  matchup: ReturnType<typeof combatMatchup>,
  keywords: readonly string[],
  adjustments: CombatAdjustments,
): LoadoutSides & { sequence?: LoadoutSides } {
  const sides = (from: MatchupSides): LoadoutSides => ({
    rules: from.attackRules,
    opponent: { keywords, rules: from.defenceRules },
    phases: { ranged: from.phaseSetup('ranged', adjustments), melee: from.phaseSetup('melee', adjustments) },
    afterLosses: from.afterLosses.map(({ units, matchup: after }) => ({
      units,
      opponent: { keywords, rules: after.defenceRules },
      phases: { ranged: after.phaseSetup('ranged', adjustments), melee: after.phaseSetup('melee', adjustments) },
    })),
  })
  return { ...sides(matchup), ...(matchup.sequenced ? { sequence: sides(matchup.sequenced) } : {}) }
}

/** A matchup's phases, with the defender once each set of its members an earlier phase can destroy is gone. */
function phasesWithLosses(attacker: CombatantSnapshot | null, defender: CombatantSnapshot | null, choices: CombatMatchupChoices) {
  const matchup = phaseMatchup(attacker, defender, choices)
  const afterLosses = defender
    ? sharedDefenceLosses(defender, matchup.target?.target?.groups).map(({ units, remaining }) => ({
        units,
        matchup: phaseMatchup(attacker, remaining, choices),
      }))
    : []
  const afterLossesIn = (phase: CombatPhase, adjustments: CombatAdjustments) =>
    afterLosses.flatMap(({ units, matchup: after }) => {
      const input = after.scenario(phase, adjustments)
      return input ? [{ units, input }] : []
    })
  return { matchup, afterLosses, afterLossesIn }
}

/** One attacker of a focus fire: the phase it attacks in, its situational adjustments and its weapon choices. */
export type FocusFireAttack = {
  attacker: CombatantSnapshot
  phase: CombatPhase
  adjustments: CombatAdjustments
  preferences: Readonly<Record<string, string>>
  /** Weapons left out of each phase; every weapon attacks without it. */
  excluded?: Readonly<Record<CombatPhase, readonly string[]>>
}

/**
 * Each attacker's attacks on one defender as a sequence resolves them in order: every step's matchup, its calculation, and
 * its attacks once earlier steps destroy members whose defences the rest of the defender shared. Rules apply as a
 * shoot-then-fight sequence applies them (`ruleInSequence`), so a rule used in one phase of the battle holds in every
 * step of that phase alone. A `steps` request resolves the inputs in order. `allocation` is the defender's, as a
 * matchup's choices hold it, so every step meets its groups in one order.
 */
export function focusFireSteps(defender: CombatantSnapshot, attacks: readonly FocusFireAttack[], allocation: readonly string[] = []) {
  const target = inSequence(defender)
  return attacks.map(({ attacker, phase, adjustments, preferences, excluded = noExclusions() }) => {
    const choices = { preferences: { ...preferences }, excluded, allocation }
    const { matchup, afterLossesIn } = phasesWithLosses(inSequence(attacker), target, choices)
    return { matchup, input: matchup.scenario(phase, adjustments), afterLosses: afterLossesIn(phase, adjustments) }
  })
}

const usedInOnePhase = (unit: CombatMember | null) =>
  Boolean(unit && [unit, ...(unit.companions ?? [])].some((member) => member.rules?.some((rule) => rule.usedIn)))

/** A unit with each rule used in one phase (`usedIn`) as the sequence applies it (`ruleInSequence`). */
export function inSequence(unit: CombatantSnapshot | null): CombatantSnapshot | null {
  if (!unit) return null
  return {
    ...unit,
    rules: unit.rules?.map(ruleInSequence),
    ...(unit.companions ? { companions: unit.companions.map((member) => inSequence(member)!) } : {}),
  }
}

/** Whether a choice picks which weapon or weapon profile attacks, rather than how the unit shoots or what it has already spent. */
const weaponChoice = (key: string) => key !== SHOOTING_TYPE_KEY && !/:(?:group|one-shot)$/.test(key)

/** The weapon a melee model fights with, from `combatPlan`, under its member's `attachedProfilePrefix` in an attached unit. */
const FOUGHT_WITH = /^(?:attached:\d+:)?melee:\d+:weapon$/
/** The `attachedProfilePrefix` a choice's key carries, or none for the unit leading the attached group. */
const memberOf = (key: string) => /^attached:\d+:/.exec(key)?.[0] ?? ''

/** Open choices making up to this many combinations are settled together, every combination scored. */
const JOINT_COMBINATIONS = 16

/**
 * The given weapon choices, with each one left open set to the option that does most against the defender, and each
 * phase's weapons in the order that does most. A phase's open choices are settled together while they make up to
 * `JOINT_COMBINATIONS` combinations, each choice taken as the others reveal it, so the best score never depends on the
 * order the unit offers them; a tie keeps the combination the unit offers first. More are settled one at a time in that
 * order with the rest at their defaults, so a unit whose choices interact may not get its best combination, though a
 * weapon's mode is also scored as the weapon its model fights with. Each combination or option is scored in its best
 * order of up to three weapons, else in the order of their characteristics (`combatAttacks`). Up to three weapons then
 * attack in the best of every order; more are placed one at a time in that order, each where it does most among those
 * already placed, which may miss the best order but never depends on the order the unit lists them in. A tie keeps the
 * option the unit lists first: never one by name or ID, which differ between a unit's catalogue and VS Data builds. The
 * order is always the search's own: one among the given choices is dropped.
 */
export async function strongestWeaponPreferences(
  attacker: CombatantSnapshot | null,
  defender: CombatantSnapshot | null,
  choices: CombatMatchupChoices,
  adjustments: CombatAdjustments,
  calculate: (requests: CombatRequest[]) => Promise<CombatAnswer[]>,
): Promise<Record<string, string>> {
  const preferences = withoutAttackOrder(choices.preferences)
  const settled = new Set(Object.keys(preferences))
  let matchup = phaseMatchup(attacker, defender, { ...choices, preferences })
  type Trial = { candidate: Record<string, string>; matchup: typeof matchup }
  type Group = { first: Trial; rest: () => Trial[] }
  const trial = (candidate: Record<string, string>): Trial => ({
    candidate,
    matchup: phaseMatchup(attacker, defender, { ...choices, preferences: { ...preferences, ...candidate } }),
  })
  /** The candidate, then in every other order of up to `EXHAUSTIVE_SEQUENCE` weapons it attacks with in the phase. */
  const inEveryOrder = (phase: CombatPhase, candidate: Record<string, string>, first = trial(candidate)): Group => {
    const keys = first.matchup.attacks?.[phase].sequence ?? []
    const orders = keys.length <= EXHAUSTIVE_SEQUENCE ? permutations(keys).slice(1) : []
    return { first, rest: () => orders.map((order) => trial({ ...candidate, [sequenceKey(phase)]: sequencePreference(order) })) }
  }
  const results = async (phase: CombatPhase, trials: readonly Trial[]) => {
    const asked = trials.flatMap((entry) => {
      const input = entry.matchup.scenario(phase, adjustments)
      return input ? [{ entry, request: { ranged: null, melee: null, [phase]: input } }] : []
    })
    const answers = asked.length ? await calculate(asked.map(({ request }) => request)) : []
    return new Map(asked.map(({ entry }, at) => [entry, answers[at]?.[phase]?.result]))
  }
  /**
   * Keeps the trial that does most in the phase, the first of those tied for it. A group's other trials run only once
   * its first resolves: they attack with the same weapons, so one too large to calculate is too large in every order.
   * Trials that differ only in their order compare by `compareOrders`; those choosing between options by
   * `compareOutcomes` alone, so a tie still keeps the option listed first.
   */
  const strongest = async (
    phase: CombatPhase,
    groups: readonly Group[],
    compare: (left: CombatResult, right: CombatResult) => number = compareOutcomes,
  ) => {
    const firsts = await results(
      phase,
      groups.map(({ first }) => first),
    )
    const others = groups.map((group) => (firsts.get(group.first) ? group.rest() : []))
    const rests = await results(phase, others.flat())
    let best: { entry: Trial; result: CombatResult } | undefined
    groups.forEach((group, at) => {
      for (const entry of [group.first, ...others[at]!]) {
        const result = firsts.get(entry) ?? rests.get(entry)
        if (result && (!best || compare(result, best.result) > 0)) best = { entry, result }
      }
    })
    if (!best) return undefined
    Object.assign(preferences, best.entry.candidate)
    matchup = best.entry.matchup
    return best.entry.candidate
  }
  /**
   * A weapon's mode is also what a model fights with: `melee:<at>:weapon` offers the mode chosen, and a weapon no model
   * fights with shows no choice of mode. Beside the other choice's default, a mode would tie with its others or never be
   * scored, so a mode is also scored as the weapon fought with, and a weapon fought with in each of its other modes. A
   * choice already settled to an option it still offers is left alone.
   */
  const linked = (phase: CombatPhase, key: string, value: string, scored: typeof matchup) =>
    (scored.plans[phase]?.choices ?? [])
      .filter(
        (choice) =>
          choice.key !== key &&
          // Option values are profile IDs within one member, so another member's choice never fights with this mode.
          memberOf(choice.key) === memberOf(key) &&
          weaponChoice(choice.key) &&
          (!settled.has(choice.key) || !choice.options.some((option) => option.value === preferences[choice.key])),
      )
      .flatMap((choice) => {
        if (FOUGHT_WITH.test(choice.key))
          return choice.value !== value && choice.options.some((option) => option.value === value)
            ? [{ [key]: value, [choice.key]: value }]
            : []
        if (!FOUGHT_WITH.test(key) || choice.value !== value) return []
        return choice.options
          .filter((option) => option.value !== value)
          .map((option) => ({ [key]: option.value, [choice.key]: option.value }))
      })
  /** The first weapon choice of the phase that is still open, beside those the candidate takes. */
  const openIn = (phase: CombatPhase, scored: typeof matchup, candidate: Record<string, string> = {}) =>
    scored.plans[phase]?.choices.find(
      (choice) => !settled.has(choice.key) && !(choice.key in candidate) && choice.options.length > 1 && weaponChoice(choice.key),
    )
  /**
   * The candidate with the choice taken. When it is a weapon's mode, the carrier fighting with that weapon keeps
   * fighting with it, in the mode taken: `melee:<at>:weapon` offers a weapon by the profile of its mode. Another carrier
   * offering the same profiles keeps its own pick, so models can split the weapons they share.
   */
  const withMode = (candidate: Record<string, string>, choice: CombatWeaponChoice, value: string) => {
    const taken = { ...candidate, [choice.key]: value }
    if (FOUGHT_WITH.test(choice.key)) return taken
    for (const [key, held] of Object.entries(candidate)) {
      const carrier = key.slice(0, -'weapon'.length)
      if (FOUGHT_WITH.test(key) && choice.key.startsWith(carrier) && choice.options.some((option) => option.value === held))
        taken[key] = value
    }
    return taken
  }
  /**
   * Every combination of the phase's open choices, each choice taken as the options before it reveal it, such as a
   * weapon's mode once a model fights with it; null past `JOINT_COMBINATIONS`.
   */
  const everyCombination = (phase: CombatPhase) => {
    const found: Trial[] = []
    const extend = (taken: Trial): boolean => {
      const open = openIn(phase, taken.matchup, taken.candidate)
      if (!open) return found.push(taken) <= JOINT_COMBINATIONS
      return open.options.every((option) => extend(trial(withMode(taken.candidate, open, option.value))))
    }
    return extend({ candidate: {}, matchup }) ? found : null
  }
  for (const phase of COMBAT_PHASES) {
    const key = sequenceKey(phase)
    const combinations = everyCombination(phase)
    if (combinations && combinations.length > 1) {
      for (const { candidate } of combinations) Object.keys(candidate).forEach((choice) => settled.add(choice))
      await strongest(
        phase,
        combinations.map((taken) => inEveryOrder(phase, taken.candidate, taken)),
      )
      // The order scored this combination alone; the phase's order is settled below.
      delete preferences[key]
    }
    for (;;) {
      const open = openIn(phase, matchup)
      if (!open) break
      settled.add(open.key)
      await strongest(
        phase,
        open.options.flatMap((option) => {
          const alone = inEveryOrder(phase, { [open.key]: option.value })
          return [alone, ...linked(phase, open.key, option.value, alone.first.matchup).map((candidate) => inEveryOrder(phase, candidate))]
        }),
      )
      // The order scored this option alone; the phase's order is settled once every choice is.
      delete preferences[key]
    }
    const keys = matchup.attacks?.[phase].sequence ?? []
    if (keys.length < 2) continue
    if (keys.length <= EXHAUSTIVE_SEQUENCE) {
      await strongest(phase, [inEveryOrder(phase, {})], compareOrders)
      continue
    }
    let placed = [keys[0]!]
    for (const next of keys.slice(1)) {
      // From the last place to the first, so a tie keeps the order of characteristics; those not yet placed follow in it.
      const [first, ...rest] = insertions(placed, next).map((order) => ({ [key]: sequencePreference(order) }))
      const chosen = await strongest(phase, [{ first: trial(first!), rest: () => rest.map(trial) }], compareOrders)
      if (!chosen) break
      placed = JSON.parse(chosen[key]!) as string[]
    }
  }
  return preferences
}

/**
 * The defender without the rules each set of its members shared, for every set an earlier phase can destroy while
 * another member survives. Members that share a name stay out: `combatUnitSequenceError` refuses their shared defences.
 */
function sharedDefenceLosses(defender: CombatantSnapshot, groups: readonly CombatTargetGroup[] | undefined) {
  if (!defender.companions?.length || !groups) return []
  const members = [defender, ...defender.companions]
  const sources = new Set(
    members.flatMap((member) =>
      (member.rules ?? []).flatMap((rule) =>
        rule.source &&
        members.filter((other) => other.sheet.name === rule.source).length === 1 &&
        rule.effects.some((effect) => effect.role === 'defender')
          ? [rule.source]
          : [],
      ),
    ),
  )
  const losses = new Map<string, string[]>()
  for (let at = 1; at < groups.length; at++) {
    const units = [...sources].filter((unit) => !groups.slice(at).some((group) => group.unit === unit))
    if (units.length) losses.set(JSON.stringify(units), units)
  }
  return [...losses.values()].map((units) => {
    const without = <Member extends CombatMember>(member: Member): Member => ({
      ...member,
      rules: member.rules?.filter((rule) => !rule.source || !units.includes(rule.source)),
    })
    return { units, remaining: { ...without(defender), companions: defender.companions!.map(without) } }
  })
}

function phaseMatchup(
  attacker: CombatantSnapshot | null,
  defender: CombatantSnapshot | null,
  { preferences, excluded, allocation }: CombatMatchupChoices,
) {
  const built = defender ? combatUnitTarget(defender) : null
  const position = (label: string) => (allocation.includes(label) ? allocation.indexOf(label) : allocation.length)
  const priority = (index: number) => {
    const group = built?.target?.groups[index]
    return (group?.character ? 2 : 0) + ((group?.damage ?? 0) > 0 ? 0 : 1)
  }
  const order = (built?.labels ?? [])
    .map((_, index) => index)
    .toSorted((a, b) => priority(a) - priority(b) || position(built!.labels[a]!) - position(built!.labels[b]!))
  const labels = order.map((index) => built!.labels[index]!)
  const target =
    built?.target && defender
      ? {
          ...built,
          labels,
          members: order.map((index) => built.members[index]!),
          target: {
            ...built.target,
            groups: order.map((index) => built.target!.groups[index]!),
            damage: defender.companions?.length ? 0 : (defender.damage ?? 0),
          },
        }
      : built
  const attackRules = attacker?.rules ?? []
  const defenceRules = defender?.rules ?? []
  const attackerKeywords = attacker ? combatUnitKeywords(attacker) : []
  const unitDefences = (phase: CombatPhase) => {
    if (!target?.target || !defender) return null
    const calculated = combatUnitTarget(defender, phase, attackRules, attackerKeywords)
    return calculated.target
      ? { ...calculated.target, groups: order.map((index) => calculated.target!.groups[index]!), damage: target.target.damage }
      : null
  }
  const ruleDefences = { ranged: unitDefences('ranged'), melee: unitDefences('melee') }
  const defencesIn = (phase: CombatPhase, adjustments: CombatAdjustments) =>
    ruleDefences[phase] ? adjustCombatTarget(ruleDefences[phase], adjustments.target ?? {}) : null
  const withExtraFeelNoPain = (defences: CombatInput['target'], adjustments: CombatAdjustments) => {
    const extra = adjustments.feelNoPain ?? null
    return {
      ...defences,
      feelNoPain: extra && (!defences.feelNoPain || extra < defences.feelNoPain) ? extra : defences.feelNoPain,
      groups: defences.groups.map((group) => ({
        ...group,
        ...(extra && group.feelNoPain !== undefined ? { feelNoPain: Math.min(group.feelNoPain ?? 7, extra) } : {}),
      })),
    }
  }
  // Attached members scope their options to their own weapons, except single-die re-rolls, which the whole unit shares.
  const targetKeywords = defender ? combatUnitKeywords(defender) : []
  // An effect only some models' weapons take is no option of the whole unit's.
  const attacking = attacker && withMemberAttacks(attacker)
  const unitAttackOptions = (phase: CombatPhase): Partial<CombatOptions> => {
    if (!attacking?.companions?.length) return combatRuleOptions(attacking?.rules ?? [], 'attacker', phase, targetKeywords)
    const memberRules = uniqueBy(
      [attacking, ...attacking.companions].flatMap((member) => member.rules ?? []),
      (rule) => rule.name,
    )
    const { singleRerolls } = combatRuleOptions(memberRules, 'attacker', phase, targetKeywords)
    return singleRerolls ? { singleRerolls } : {}
  }
  const attackOptions = { ranged: unitAttackOptions('ranged'), melee: unitAttackOptions('melee') }
  const snapShooting = attacker ? snapShootingRoll(attacker) : undefined
  // Plunging Fire has no effect where either unit is an AIRCRAFT unit (Core Rules 23.03).
  const aircraft = [...attackerKeywords, ...targetKeywords].some((keyword) => combatTextKey(keyword) === 'aircraft')
  const defenceOptions = {
    ranged: combatRuleOptions(defenceRules, 'defender', 'ranged', attackerKeywords),
    melee: combatRuleOptions(defenceRules, 'defender', 'melee', attackerKeywords),
  }
  // Each unit's single-die re-rolls are its own, so the defender's save re-roll joins the attacker's.
  const inheritedIn = (phase: CombatPhase) => {
    const singleRerolls = [...(attackOptions[phase].singleRerolls ?? []), ...(defenceOptions[phase].singleRerolls ?? [])]
    return {
      ...DEFAULT_COMBAT_OPTIONS,
      ...attackOptions[phase],
      ...defenceOptions[phase],
      ...(singleRerolls.length ? { singleRerolls } : {}),
    }
  }
  const inherited = { ranged: inheritedIn('ranged'), melee: inheritedIn('melee') }
  const inheritedOptions = (phase: CombatPhase) => inherited[phase]
  const options = (phase: CombatPhase, adjustments: CombatAdjustments): CombatOptions => {
    const attack = attackOptions[phase]
    const defence = defenceOptions[phase]
    const base = inheritedOptions(phase)
    const shared = adjustments.all ?? {}
    const specific = adjustments[phase] ?? {}
    const extra = combineAttackAdjustments(shared, specific)
    const better = (field: 'hitReroll' | 'woundReroll') => bestReroll(base[field], extra[field])
    // A save is the defender's roll, so its Command Re-roll is the defender's own and stacks with the attacker's.
    // Settings saved before it moved hold it among the attacker's choices.
    const attackerReroll = extra.commandReroll === 'save' ? undefined : extra.commandReroll
    const singleRerolls = [
      ...(base.singleRerolls ?? []),
      ...(adjustments.target?.commandReroll || extra.commandReroll === 'save' ? (['save'] as const) : []),
    ]
    const resolvedOptions: CombatOptions = {
      ...base,
      cover: base.cover || Boolean(extra.cover),
      ...(phase === 'ranged' && extra.plungingFire && !aircraft ? { plungingFire: true } : {}),
      halfRange: base.halfRange || Boolean(extra.halfRange),
      ...(extra.distance ? { distance: extra.distance } : {}),
      heavy: base.heavy || Boolean(extra.heavy),
      charged: base.charged || Boolean(extra.charged),
      lethal: extra.lethal ?? base.lethal,
      indirectFire: extra.indirectFire ?? base.indirectFire,
      ...(attackerReroll ? { commandReroll: attackerReroll } : {}),
      ...(singleRerolls.length ? { singleRerolls } : {}),
      hitModifier: (attack.hitModifier ?? 0) + (defence.hitModifier ?? 0) + (extra.hitModifier ?? 0),
      woundModifier: (attack.woundModifier ?? 0) + (defence.woundModifier ?? 0) + (extra.woundModifier ?? 0),
      hitReroll: better('hitReroll'),
      woundReroll: better('woundReroll'),
      positiveWoundModifier:
        (attack.positiveWoundModifier ?? 0) +
        (defence.positiveWoundModifier ?? 0) +
        Math.max(0, shared.woundModifier ?? 0) +
        Math.max(0, specific.woundModifier ?? 0),
      psychicHitModifier:
        (attack.psychicHitModifier ?? 0) +
        (defence.psychicHitModifier ?? 0) +
        Math.max(0, shared.hitModifier ?? 0) +
        Math.max(0, specific.hitModifier ?? 0),
      phase,
    }
    return phase === 'ranged' && snapShooting ? asSnapShooting(resolvedOptions, snapShooting) : resolvedOptions
  }
  const attacks = attacker ? combatAttacks(attacker, { keywords: targetKeywords, rules: defenceRules }, preferences, excluded) : null
  const weaponAdjustment = (phase: CombatPhase, adjustments: CombatAdjustments): WeaponAdjustment => {
    const adjustment = combineWeaponAdjustments(adjustments.weapons?.all ?? {}, adjustments.weapons?.[phase] ?? {})
    if (phase !== 'ranged' || !snapShooting) return adjustment
    const { skill: _skill, criticalHit: _criticalHit, sustained: _sustained, lethal: _lethal, ...rest } = adjustment
    return rest
  }
  const scenario = (phase: CombatPhase, adjustments: CombatAdjustments): CombatInput | null => {
    const defences = defencesIn(phase, adjustments)
    if (!attacks || attacker?.allocationRequired || attacker?.companions?.some((member) => member.allocationRequired) || !defences)
      return null
    const phaseTarget = withExtraFeelNoPain(defences, adjustments)
    const resolvedOptions = options(phase, adjustments)
    return (
      combatAttackInput(attacks[phase], phaseTarget, resolvedOptions, weaponAdjustment(phase, adjustments)) ??
      (attacks[phase].base?.weapons.length === 0 && attacks[phase].base?.mortalWounds.length === 0
        ? { target: phaseTarget, weapons: [], options: resolvedOptions }
        : null)
    )
  }
  /** The dice result each attacking profile needs, with and without the -1 a shooting type costs it, and whether it is Snap Shooting's own. */
  const hitRolls = (phase: CombatPhase, adjustments: CombatAdjustments) => {
    const input = scenario(phase, adjustments)
    const profileIds = attacks?.[phase].base?.profileIds ?? []
    return new Map(
      (input?.weapons ?? []).map((weapon, index) => [
        profileIds[index]!,
        {
          needed: hitRollNeeded(weapon, input!.options),
          withoutPenalty: hitRollNeeded({ ...weapon, hitModifier: (weapon.hitModifier ?? 0) + 1 }, input!.options),
          ...(input!.options.snapShooting ? { snapShooting: true as const } : {}),
        },
      ]),
    )
  }
  /** Each weapon of a phase's scenario by its place there: its name, how many attack, and the attached unit's member carrying it. */
  const weaponNames = (phase: CombatPhase) => {
    const attack = attacks?.[phase]
    const members = attacker ? [attacker, ...(attacker.companions ?? [])] : []
    return (attack?.base?.profileIds ?? []).map((id, index) => ({
      name: attack!.plan.active.find((entry) => entry.profile.id === id)?.profile.name ?? 'Weapon',
      count: attack!.base!.weapons[index]!.count,
      ...(members.length > 1 ? { unit: members[Number(/^attached:(\d+):/.exec(attack!.sequence[index]!)?.[1] ?? 0)]?.sheet.name } : {}),
    }))
  }
  const phaseSetup = (phase: CombatPhase, adjustments: CombatAdjustments) => {
    const defences = defencesIn(phase, adjustments)
    return defences
      ? {
          target: withExtraFeelNoPain(defences, adjustments),
          options: options(phase, adjustments),
          adjustment: weaponAdjustment(phase, adjustments),
        }
      : null
  }
  return {
    target,
    labels,
    attackRules,
    defenceRules,
    defencesIn,
    inheritedOptions,
    options,
    aircraft,
    attacks,
    plans: { ranged: attacks?.ranged.plan ?? null, melee: attacks?.melee.plan ?? null },
    scenario,
    hitRolls,
    weaponNames,
    phaseSetup,
    sequenceError: defender ? combatUnitSequenceError(defender, target?.target?.groups) : undefined,
  }
}

/**
 * The options as Snap Shooting takes them, without those that change a Hit roll it makes on its own terms, so one that does
 * nothing leaves the calculation as it was and is told apart as such.
 */
function asSnapShooting(options: CombatOptions, hitsOn: number): CombatOptions {
  const { plungingFire: _plungingFire, stealth: _stealth, psychicHitModifier: _psychic, commandReroll, singleRerolls, ...rest } = options
  const rerolls = singleRerolls?.filter((kind) => kind !== 'hit') ?? []
  return {
    ...rest,
    snapShooting: hitsOn,
    cover: false,
    heavy: false,
    indirectFire: 'direct',
    hitModifier: 0,
    hitReroll: 'none',
    ...(commandReroll && commandReroll !== 'hit' ? { commandReroll } : {}),
    ...(rerolls.length ? { singleRerolls: rerolls } : {}),
  }
}

const resolved = (calculate: () => CombatResult) => {
  try {
    return { result: calculate() }
  } catch (error) {
    return { error: error instanceof Error ? error.message : 'The simulation failed.' }
  }
}

/** Each requested phase alone, then shooting carried into melee when both resolve and the sequence is supported. */
export function resolveCombatRequest(request: CombatRequest, maxWork?: number | CombatWorkBudget): CombatAnswer {
  if (request.steps)
    return { ranged: null, melee: null, steps: calculateCombatSteps(request.steps.inputs, maxWork, request.steps.afterLosses) }
  const { breakdown } = request
  const answer: CombatAnswer = {
    ranged: request.ranged ? resolved(() => calculateCombat(request.ranged!, maxWork, { breakdown })) : null,
    melee: request.melee ? resolved(() => calculateCombat(request.melee!, maxWork, { breakdown })) : null,
  }
  if (request.ranged && request.melee && answer.ranged?.result && answer.melee?.result) {
    const sequence = request.sequence ?? { ranged: request.ranged, melee: request.melee, meleeAfterLosses: request.meleeAfterLosses }
    answer.combined = request.sequenceError
      ? { error: request.sequenceError }
      : resolved(() => calculateCombatSequence([sequence.ranged, sequence.melee], maxWork, [[], sequence.meleeAfterLosses]))
  }
  return answer
}
