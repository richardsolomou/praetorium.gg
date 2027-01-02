import {
  COMBAT_PHASES,
  DEFAULT_COMBAT_OPTIONS,
  SNAP_SHOOTING_IGNORES,
  calculateCombat,
  calculateCombatSequence,
  calculateCombatSteps,
  bestReroll,
  hitRollNeeded,
  type CombatAfterLosses,
  type CombatInput,
  type CombatOpenings,
  type CombatOptions,
  type CombatResult,
  type CombatPhase,
  type CombatTargetGroup,
  type CombatWorkBudget,
} from './combat'
import { cachedIn, RecentlyUsed, remember, uniqueBy } from './collections'
import { without as withoutFields } from './combatAdjustmentEffects'
import {
  adjustCombatTarget,
  combineAttackAdjustments,
  combineWeaponAdjustments,
  type CombatAdjustments,
  type WeaponAdjustment,
} from './combatAdjustments'
import { compareOrders, compareOutcomes, EXHAUSTIVE_SEQUENCE, insertions, permutations, type LoadoutSides } from './combatLoadouts'
import { preferredWeaponOption, SHOOTING_TYPE_KEY, type CombatWeaponChoice } from './combatProfiles'
import { combatTextKey } from './combatRuleText'
import { combatRuleOptions, companionWeaponDefences, ruleInSequence, snapShootingOf, withMemberAttacks } from './combatRules'
import {
  attackerRuleProfiles,
  combatAttackInput,
  combatAttacks,
  sequenceKey,
  sequencePreference,
  withoutAttackOrder,
  type CombatAttacksHeld,
} from './combatScenario'
import { combatUnitKeywords, combatUnitSequenceError, combatUnitTarget, type CombatMember } from './combatUnit'

export type CombatantSnapshot = CombatMember & { ruleChoices?: Readonly<Record<string, number>> }
export type CombatMatchupChoices = {
  preferences: Readonly<Record<string, string>>
  excluded: Readonly<Record<CombatPhase, readonly string[]>>
  /** Defence-group labels the player moved earlier in the allocation order. */
  allocation: readonly string[]
}
export const noExclusions = (): Record<CombatPhase, string[]> => ({ ranged: [], melee: [] })
export type CombatRequest = Record<CombatPhase, CombatInput | null> & {
  sequenceError?: string
  /** The melee attacks once shooting destroys members whose defences the rest of the unit shared. */
  meleeAfterLosses?: CombatAfterLosses[]
  /**
   * The phases shooting carries into melee, only where a rule is used in one phase of the battle (`usedIn`) and so holds in that phase
   * alone.
   */
  sequence?: { ranged: CombatInput; melee: CombatInput; meleeAfterLosses?: CombatAfterLosses[] }
  /** Several attackers' attacks on one defender in order (`focusFireSteps`); such a request is answered with them alone. */
  steps?: { inputs: CombatInput[]; afterLosses: (CombatAfterLosses[] | undefined)[] }
  /** Answers each phase alone with what every weapon does in it (`CombatResult.breakdown`). */
  breakdown?: boolean
}
type CombatPhaseAnswer = { result?: CombatResult; error?: string } | null
export type CombatAnswer = Record<CombatPhase, CombatPhaseAnswer> & {
  combined?: CombatPhaseAnswer
  steps?: ReturnType<typeof calculateCombatSteps>
}

export function combatMatchup(
  attacker: CombatantSnapshot | null,
  defender: CombatantSnapshot | null,
  choices: CombatMatchupChoices,
  grounds?: MatchupGrounds,
) {
  const { matchup, afterLosses, afterLossesIn } = phasesWithLosses(attacker, defender, choices, grounds)
  // A rule used in one phase of the battle, as a once-per-battle save, holds in that phase alone once shooting leads into melee.
  const sequenced =
    usedInOnePhase(attacker) || usedInOnePhase(defender)
      ? phasesWithLosses(inSequence(attacker), inSequence(defender), choices, grounds)
      : null
  const sequenceIn = (adjustments: CombatAdjustments): CombatRequest['sequence'] => {
    if (!sequenced) return undefined
    const ranged = sequenced.matchup.scenario('ranged', adjustments)
    const melee = sequenced.matchup.scenario('melee', adjustments)
    if (!ranged || !melee) return undefined
    const meleeAfterLosses = sequenced.afterLossesIn('melee', adjustments)
    return { ranged, melee, ...(meleeAfterLosses.length ? { meleeAfterLosses } : {}) }
  }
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
    /** As a shoot-then-fight sequence applies its rules (`ruleInSequence`), where one is used in one phase. */
    sequenced: sequenced && { ...sequenced.matchup, afterLosses: sequenced.afterLosses },
    request,
  }
}

type PhaseMatchup = ReturnType<MatchupGround>
type MatchupSides = PhaseMatchup & { afterLosses: { units: string[]; matchup: PhaseMatchup }[] }

/** `keywords` are the defender's. */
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

/** Adds the defender once each set of its members an earlier phase can destroy is gone. */
function phasesWithLosses(
  attacker: CombatantSnapshot | null,
  defender: CombatantSnapshot | null,
  choices: CombatMatchupChoices,
  grounds?: MatchupGrounds,
) {
  const matchup = groundOf(attacker, defender, choices, grounds)(choices.preferences)
  const afterLosses = defender
    ? sharedDefenceLosses(defender, matchup.target?.target?.groups).map(({ units, remaining }) => ({
        units,
        matchup: groundOf(attacker, remaining, choices, grounds)(choices.preferences),
      }))
    : []
  const afterLossesIn = (phase: CombatPhase, adjustments: CombatAdjustments) =>
    afterLosses.flatMap(({ units, matchup: after }) => {
      const input = after.scenario(phase, adjustments)
      return input ? [{ units, input }] : []
    })
  return { matchup, afterLosses, afterLossesIn }
}

export type FocusFireAttack = {
  attacker: CombatantSnapshot
  phase: CombatPhase
  adjustments: CombatAdjustments
  preferences: Readonly<Record<string, string>>
  /** Every weapon attacks without it. */
  excluded?: Readonly<Record<CombatPhase, readonly string[]>>
}

/**
 * Rules apply as a sequence applies them (`ruleInSequence`), so one used in one phase holds in every step of that phase alone;
 * `allocation` is the defender's, so every step meets its groups in one order.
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

export function inSequence(unit: CombatantSnapshot | null): CombatantSnapshot | null {
  if (!unit) return null
  return {
    ...unit,
    rules: unit.rules?.map(ruleInSequence),
    ...(unit.companions ? { companions: unit.companions.map((member) => inSequence(member)!) } : {}),
  }
}

/** Rather than how the unit shoots or what it has already spent. */
export const weaponChoice = (key: string) => key !== SHOOTING_TYPE_KEY && !/:(?:group|one-shot)$/.test(key)

/** The weapon a melee model fights with, from `combatPlan`, under its member's `attachedProfilePrefix`. */
const FOUGHT_WITH = /^(?:attached:\d+:)?melee:\d+:weapon$/
/** Empty for the unit leading the attached group. */
const memberOf = (key: string) => /^attached:\d+:/.exec(key)?.[0] ?? ''

/** Open choices making up to this many combinations are settled together, every combination scored. */
export const JOINT_COMBINATIONS = 16

/**
 * Sets each open choice to the option that does most and each phase's weapons in the order that does most: exhaustively up to
 * `JOINT_COMBINATIONS` and `EXHAUSTIVE_SEQUENCE`, else one at a time, which may miss the best. Ties keep the unit's listed order, never a
 * name or ID, which differ between catalogue and VS Data builds, and a given attack order is dropped.
 */
export async function strongestWeaponPreferences(
  attacker: CombatantSnapshot | null,
  defender: CombatantSnapshot | null,
  choices: CombatMatchupChoices,
  adjustments: CombatAdjustments,
  calculate: (requests: CombatRequest[]) => Promise<CombatAnswer[]>,
  grounds?: MatchupGrounds,
): Promise<Record<string, string>> {
  const preferences = withoutAttackOrder(choices.preferences)
  const settled = new Set(Object.keys(preferences))
  const under = groundOf(attacker, defender, choices, grounds)
  let matchup = under(preferences)
  type Trial = { candidate: Record<string, string>; matchup: typeof matchup }
  type Group = { first: Trial; rest: () => Trial[] }
  const trial = (candidate: Record<string, string>): Trial => ({
    candidate,
    matchup: under({ ...preferences, ...candidate }),
  })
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
   * Keeps the first of the trials tied for the most. A group's other trials run only once its first resolves, since the same weapons too
   * large to calculate once are too large in every order; only trials that differ in order alone compare by `compareOrders`.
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
   * A mode ties with its others unless its model fights with that weapon, so each is also scored as the weapon fought with, leaving alone
   * a settled choice that still offers its option.
   */
  const linked = (phase: CombatPhase, key: string, value: string, scored: typeof matchup) =>
    (scored.plans[phase]?.choices ?? [])
      .filter(
        (choice) =>
          choice.key !== key &&
          // Option values are profile IDs within one member, so another member's choice never fights with this mode.
          memberOf(choice.key) === memberOf(key) &&
          weaponChoice(choice.key) &&
          (!settled.has(choice.key) || !preferredWeaponOption(choice.options, preferences[choice.key])),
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
  const openIn = (phase: CombatPhase, scored: typeof matchup, candidate: Record<string, string> = {}) =>
    scored.plans[phase]?.choices.find(
      (choice) => !settled.has(choice.key) && !(choice.key in candidate) && choice.options.length > 1 && weaponChoice(choice.key),
    )
  /**
   * The carrier fighting with a weapon whose mode is taken keeps fighting with it in that mode, while another carrier offering the same
   * profiles keeps its own pick, so models can split the weapons they share.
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
   * Each choice is taken as the options before it reveal it, such as a weapon's mode once a model fights with it; null past
   * `JOINT_COMBINATIONS`.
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

/** The choices that do most, and everything the screen shows of the matchup under them; `compared` is the same matchup under other adjustments. */
export async function settleMatchup(
  attacker: CombatantSnapshot,
  defender: CombatantSnapshot,
  choices: CombatMatchupChoices,
  adjustments: CombatAdjustments,
  calculate: (requests: CombatRequest[]) => Promise<CombatAnswer[]>,
  compared?: CombatAdjustments,
  grounds?: MatchupGrounds,
) {
  const preferences = await strongestWeaponPreferences(attacker, defender, choices, adjustments, calculate, grounds)
  const { excluded, allocation } = choices
  const matchup = combatMatchup(attacker, defender, { preferences, excluded, allocation }, grounds)
  const [answer, without] = await calculate([
    { ...matchup.request(adjustments), breakdown: true },
    ...(compared ? [matchup.request(compared)] : []),
  ])
  return { preferences, answer: answer!, ...(without ? { without } : {}) }
}

/**
 * For every set of members an earlier phase can destroy while another survives; those that share a name stay out, as
 * `combatUnitSequenceError` refuses their shared defences.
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

/** The defender's groups in the order attacks are allocated to them: Characters last, a wounded group first, then as the player chose. */
function targetInOrder(defender: CombatantSnapshot | null, allocation: CombatMatchupChoices['allocation']) {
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
  return { order, labels, target }
}

const withExtraFeelNoPain = (defences: CombatInput['target'], extra: number | null) => ({
  ...defences,
  feelNoPain: extra && (!defences.feelNoPain || extra < defences.feelNoPain) ? extra : defences.feelNoPain,
  groups: defences.groups.map((group) => ({
    ...group,
    ...(extra && group.feelNoPain !== undefined ? { feelNoPain: Math.min(group.feelNoPain ?? 7, extra) } : {}),
  })),
})

/**
 * What each matchup settles whatever the adjustments and weapon preferences, for a caller asking about the same units again and again;
 * keyed by everything about the units, so a copy of one asked about before is known.
 */
export type MatchupGrounds = Map<string, MatchupGround>
type MatchupGround = ReturnType<typeof matchupGround>
export const matchupGrounds = (limit: number): MatchupGrounds => new RecentlyUsed(limit)

function groundOf(
  attacker: CombatantSnapshot | null,
  defender: CombatantSnapshot | null,
  { excluded, allocation }: Omit<CombatMatchupChoices, 'preferences'>,
  grounds?: MatchupGrounds,
): MatchupGround {
  const ground = () => matchupGround(attacker, defender, excluded, allocation)
  return grounds ? remember(grounds, JSON.stringify([attacker, defender, excluded, allocation]), ground) : ground()
}

function matchupGround(
  attacker: CombatantSnapshot | null,
  defender: CombatantSnapshot | null,
  excluded: CombatMatchupChoices['excluded'],
  allocation: CombatMatchupChoices['allocation'],
) {
  const { order, labels, target } = targetInOrder(defender, allocation)
  const attackRules = attacker?.rules ?? []
  const defenceRules = [...(defender?.rules ?? []), ...companionWeaponDefences(defender?.companions)]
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
  const snapShooting = attacker ? snapShootingOf(attacker) : undefined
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
    // A save's Command Re-roll is the defender's own and stacks with the attacker's; settings saved before it moved hold it among the
    // attacker's choices.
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
  const opponent = { keywords: targetKeywords, rules: defenceRules }
  const sheets = attacker ? attackerRuleProfiles(attacker, opponent) : []
  const held: CombatAttacksHeld = new Map()
  const sequenceError = defender ? combatUnitSequenceError(defender, target?.target?.groups) : undefined
  const weaponAdjustment = (phase: CombatPhase, adjustments: CombatAdjustments): WeaponAdjustment => {
    const adjustment = combineWeaponAdjustments(adjustments.weapons?.all ?? {}, adjustments.weapons?.[phase] ?? {})
    if (phase !== 'ranged' || !snapShooting) return adjustment
    return withoutFields(adjustment, ...SNAP_SHOOTING_IGNORES.weapon)
  }
  const setups = new WeakMap<CombatAdjustments, Map<string, ReturnType<typeof setupIn>>>()
  const setupIn = (phase: CombatPhase, adjustments: CombatAdjustments) => {
    const defences = defencesIn(phase, adjustments)
    return defences
      ? {
          target: withExtraFeelNoPain(defences, adjustments.feelNoPain ?? null),
          options: options(phase, adjustments),
          adjustment: weaponAdjustment(phase, adjustments),
        }
      : null
  }
  const phaseSetup = (phase: CombatPhase, adjustments: CombatAdjustments) =>
    cachedIn(setups, adjustments, phase, () => setupIn(phase, adjustments))
  const unallocated = attacker?.allocationRequired || attacker?.companions?.some((member) => member.allocationRequired)
  return (preferences: CombatMatchupChoices['preferences']) => {
    const attacks = attacker ? combatAttacks(attacker, opponent, preferences, excluded, sheets, held) : null
    const scenario = (phase: CombatPhase, adjustments: CombatAdjustments): CombatInput | null => {
      const setup = phaseSetup(phase, adjustments)
      if (!attacks || unallocated || !setup) return null
      return (
        combatAttackInput(attacks[phase], setup.target, setup.options, setup.adjustment) ??
        (attacks[phase].base?.weapons.length === 0 && attacks[phase].base?.mortalWounds.length === 0
          ? { target: setup.target, weapons: [], options: setup.options }
          : null)
      )
    }
    /** With and without the -1 a shooting type costs it. */
    const hitRolls = (phase: CombatPhase, adjustments: CombatAdjustments) => {
      const input = scenario(phase, adjustments)
      const profileIds = attacks?.[phase].base?.profileIds ?? []
      return new Map(
        (input?.weapons ?? []).map((weapon, index) => [
          profileIds[index]!,
          {
            needed: hitRollNeeded(weapon, input!.options),
            withoutPenalty: hitRollNeeded({ ...weapon, hitModifier: (weapon.hitModifier ?? 0) + 1 }, input!.options),
          },
        ]),
      )
    }
    const weaponNames = (phase: CombatPhase) => {
      const attack = attacks?.[phase]
      const members = attacker ? [attacker, ...(attacker.companions ?? [])] : []
      return (attack?.base?.profileIds ?? []).map((id, index) => ({
        name: attack!.plan.active.find((entry) => entry.profile.id === id)?.profile.name ?? 'Weapon',
        count: attack!.base!.weapons[index]!.count,
        ...(members.length > 1 ? { unit: members[Number(/^attached:(\d+):/.exec(attack!.sequence[index]!)?.[1] ?? 0)]?.sheet.name } : {}),
      }))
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
      sequenceError,
    }
  }
}

/** Drops the options that change a Hit roll Snap Shooting makes on its own terms, so one that does nothing is told apart. */
function asSnapShooting(
  { commandReroll, singleRerolls, ...options }: CombatOptions,
  shooting: NonNullable<ReturnType<typeof snapShootingOf>>,
): CombatOptions {
  const rerolls = singleRerolls?.filter((kind) => kind !== 'hit') ?? []
  return {
    ...DEFAULT_COMBAT_OPTIONS,
    ...withoutFields(options, ...SNAP_SHOOTING_IGNORES.options),
    ...shooting,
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
export function resolveCombatRequest(request: CombatRequest, maxWork?: number | CombatWorkBudget, openings?: CombatOpenings): CombatAnswer {
  if (request.steps)
    return { ranged: null, melee: null, steps: calculateCombatSteps(request.steps.inputs, maxWork, request.steps.afterLosses) }
  const { breakdown } = request
  const answer: CombatAnswer = {
    ranged: request.ranged ? resolved(() => calculateCombat(request.ranged!, maxWork, { breakdown, openings })) : null,
    melee: request.melee ? resolved(() => calculateCombat(request.melee!, maxWork, { breakdown, openings })) : null,
  }
  if (request.ranged && request.melee && answer.ranged?.result && answer.melee?.result) {
    const sequence = request.sequence ?? { ranged: request.ranged, melee: request.melee, meleeAfterLosses: request.meleeAfterLosses }
    answer.combined = request.sequenceError
      ? { error: request.sequenceError }
      : resolved(() => calculateCombatSequence([sequence.ranged, sequence.melee], maxWork, [[], sequence.meleeAfterLosses], { openings }))
  }
  return answer
}
