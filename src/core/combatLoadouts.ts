import { byId, groupBy, RecentlyUsed, remember } from './collections'
import type { Datasheet } from './datasheet'
import {
  COMBAT_PHASES,
  calculateCombat,
  calculateCombatSequence,
  combatOpenings,
  type CombatAfterLosses,
  type CombatInput,
  type CombatOptions,
  type CombatResult,
  type CombatPhase,
} from './combat'
import type { RosterPick } from './roster'
import type { WeaponAdjustment } from './combatAdjustments'
import { carriedCount, type CombatCarrier } from './combatLoadout'
import { SHOOTING_TYPE_KEY } from './combatProfiles'
import {
  attackerRuleProfiles,
  combatAttackInput,
  combatAttacks,
  combatWeaponInputs,
  sequenceKey,
  sequencePreference,
  withoutAttackOrder,
  type CombatAttacker,
  type CombatAttacksHeld,
  type CombatOpponent,
} from './combatScenario'
import { weaponPhase } from './datasheetStructure'
import { wargearKey } from './wargearNames'
import { heldWeaponAbilities, weaponModesOf } from './weaponModes'
import { activeCombatRules, combatRuleDefences, combatRuleOptions, ruleInSequence, type CombatRule } from './combatRules'

export type LoadoutOptimizationMode = 'combined' | CombatPhase

/** Built the way the roster would from the current loadout: taken outright (0), or given to one more (1) or one fewer (−1) model. */
export type LoadoutOption = { group: string; entry: string; step: -1 | 0 | 1; carriers: CombatCarrier[] }
export type LoadoutSpace = { carriers: CombatCarrier[]; weapons: Datasheet['profiles']; choices: LoadoutOption[][] }
export const namespaceCarriers = (entries: readonly CombatCarrier[], prefix: string) =>
  entries.map((carrier) => ({
    ...carrier,
    ...(carrier.modelProfileIds ? { modelProfileIds: carrier.modelProfileIds.map((id) => `${prefix}${id}`) } : {}),
    ...(carrier.defenceProfileIds ? { defenceProfileIds: carrier.defenceProfileIds.map((id) => `${prefix}${id}`) } : {}),
    weapons: carrier.weapons.map((weapon) => ({
      ...weapon,
      ...(weapon.profileIds ? { profileIds: weapon.profileIds.map((id) => `${prefix}${id}`) } : {}),
    })),
  }))

const namespaceProfiles = (profiles: Datasheet['profiles'], prefix: string) =>
  profiles.map((profile) => ({
    ...profile,
    id: `${prefix}${profile.id}`,
    ...(profile.baseProfile ? { baseProfile: `${prefix}${profile.baseProfile}` } : {}),
  }))

/** Prefixes every profile ID a sheet holds, as `namespaceCarriers` does its carriers'. */
export function namespaceSheet<Sheet extends Datasheet>(sheet: Sheet, prefix: string): Sheet {
  return {
    ...sheet,
    profiles: namespaceProfiles(sheet.profiles, prefix),
    ...(sheet.defence ? { defence: namespaceProfiles(sheet.defence, prefix) } : {}),
    ...(sheet.bearerLines
      ? {
          bearerLines: Object.fromEntries(
            Object.entries(sheet.bearerLines).map(([ability, lines]) => [ability, lines.map((id) => `${prefix}${id}`)]),
          ),
        }
      : {}),
  }
}

export function namespaceLoadoutSpace(space: LoadoutSpace, prefix: string): LoadoutSpace {
  const carriers = (entries: CombatCarrier[]) => namespaceCarriers(entries, prefix)
  return {
    carriers: carriers(space.carriers),
    weapons: namespaceProfiles(space.weapons, prefix),
    choices: space.choices.map((choices) => choices.map((choice) => ({ ...choice, carriers: carriers(choice.carriers) }))),
  }
}
export type LoadoutCandidate = {
  members: { pickIndex: number; pick: RosterPick; sheet: Datasheet; models: number; carriers: CombatCarrier[]; rules: CombatRule[] }[]
  /** Optional wargear that costs no points and replaces nothing, which `compareLoadouts` prefers on a tie. */
  freeAdditions?: number
  wargearPoints?: number
  /** Each member's weapon choices as taken, keyed by pick index and choice, for `loadoutChanges`. */
  wargear?: Record<string, string>
  /** How many weapon choices differ from the player's starting loadout, which `compareLoadouts` keeps closest to. */
  changes?: number
}
export type LoadoutCandidates = { candidates: LoadoutCandidate[] }
/** A `local` search holds only the loadouts near the requested one, because the unit allows too many to visit. */
export type LoadoutBatch = LoadoutCandidates & { built: number; scheduled: number; estimated: number; done: boolean; local: boolean }
export type OptimizedLoadout = {
  picks: { pickIndex: number; pick: RosterPick }[]
  preferences: Record<string, string>
  /** As the simulator fields the loadout, each phase in its best attack order. */
  result: CombatResult
  /**
   * What `optimizeLoadout` ranked by, with weapons in the order of their characteristics, so the best of several searches is the best of
   * them searched as one; never answered or stored.
   */
  ranking?: RankedOutcome
  freeAdditions?: number
  wargearPoints?: number
  changes?: number
}
/** `reason` is the first one a candidate could not be estimated for. */
export type LoadoutOptimization = { best?: OptimizedLoadout; skipped: number; reason?: string }

/**
 * A member keeps the size its loadout was scored at, since spreads on a pick that names no size would grow the unit by the models they
 * hold.
 */
export function applyOptimizedLoadout<T extends RosterPick>(picks: readonly T[], optimized: OptimizedLoadout['picks']): T[] {
  const updates = new Map(optimized.map((member) => [member.pickIndex, member.pick]))
  return picks.map((pick, index) => {
    const update = updates.get(index)
    return update
      ? {
          ...pick,
          ...(update.models === undefined ? {} : { models: update.models }),
          choices: update.choices,
          spreads: update.spreads,
          ...(update.vs ? { vs: update.vs } : {}),
        }
      : pick
  })
}
export type LoadoutScore = Record<CombatPhase, CombatResult | null>

export const isWeaponProfile = (profile: Datasheet['profiles'][number]) => weaponPhase(profile.type) !== null

/** Each weapon profile it could carry is counted from the carriers that hold it. */
export function loadoutSheet(sheet: Datasheet, weapons: Datasheet['profiles'], carriers: readonly CombatCarrier[]): Datasheet {
  const held = (profile: Datasheet['profiles'][number]) => carriers.reduce((total, carrier) => total + carriedCount(carrier, profile), 0)
  // The matchup's own profiles keep variants the every-weapon view can merge and the order that picks each default mode; the view adds
  // what the unit does not carry between them.
  const own = sheet.profiles.filter(isWeaponProfile)
  const profiles: Datasheet['profiles'] = []
  let next = 0
  for (const profile of weapons) {
    const at = own.findIndex((entry) => entry.id === profile.id)
    if (at < 0) profiles.push(profile)
    else if (at >= next) {
      profiles.push(...own.slice(next, at + 1))
      next = at + 1
    }
  }
  profiles.push(...own.slice(next))
  return {
    ...sheet,
    profiles: [
      ...sheet.profiles.filter((profile) => !isWeaponProfile(profile)),
      ...profiles.flatMap((profile) => {
        const count = held(profile)
        return count ? [{ ...profile, count }] : []
      }),
    ],
  }
}

const SAME = 1e-9
const OUTCOME_PRIORITIES = ['wipe', 'meanKills', 'meanDamage'] as const
export type OutcomePriority = (typeof OUTCOME_PRIORITIES)[number]

function outcomePriority(left: RankedOutcome, right: RankedOutcome): OutcomePriority | undefined {
  for (const field of OUTCOME_PRIORITIES) {
    if (Math.abs(left[field] - right[field]) > SAME) return field
  }
  return undefined
}

export type RankedOutcome = Pick<CombatResult, OutcomePriority>

/** Positive when `left` is the better attack: likelier to destroy the unit, then more models, then more wounds. */
export function compareOutcomes(left: RankedOutcome, right: RankedOutcome) {
  const field = outcomePriority(left, right)
  return field ? left[field] - right[field] : 0
}

/**
 * Positive when `left` is the better order of the same attacks, breaking ties by what it does past the last model; means count in whole
 * steps of `SAME`, never compared pairwise, so two orders that each tie a third tie each other.
 */
export function compareOrders(left: CombatResult, right: CombatResult) {
  for (const field of [...OUTCOME_PRIORITIES, 'uncappedKills', 'uncappedDamage'] as const) {
    const [mine, theirs] = [left[field], right[field]]
    // An order leaves its uncapped means out where it is likelier to wipe the larger target, so it ranks above one showing them.
    if (mine === undefined || theirs === undefined) {
      if (mine !== theirs) return mine === undefined ? 1 : -1
      continue
    }
    const steps = Math.round(mine / SAME) - Math.round(theirs / SAME)
    if (steps) return steps
  }
  return 0
}

/** Longer orders are built a weapon at a time. */
export const EXHAUSTIVE_SEQUENCE = 3

/** In lexicographic order of their positions, so the first is `keys` itself. */
export function permutations(keys: readonly string[]): string[][] {
  if (keys.length < 2) return [[...keys]]
  return keys.flatMap((key, at) => permutations(keys.toSpliced(at, 1)).map((rest) => [key, ...rest]))
}

/** From the last place to the first, so a tie keeps the order `placed` was built in. */
export const insertions = (placed: readonly string[], next: string) =>
  placed.map((_, at) => placed.toSpliced(placed.length - at, 0, next)).concat([[next, ...placed]])

/**
 * Every order of up to `EXHAUSTIVE_SEQUENCE`, else one key at a time where it does most; ties keep the earlier order, and undefined means
 * the first order tried cannot be calculated.
 */
function bestAttackOrder(keys: readonly string[], score: (order: readonly string[]) => CombatResult | undefined) {
  const strongest = (orders: readonly string[][]) => {
    let best: { order: string[]; result: CombatResult } | undefined
    for (const order of orders) {
      const result = score(order)
      // Every order attacks with the same weapons, so one too large to calculate is too large in all of them.
      if (!result && !best) return undefined
      if (result && (!best || compareOrders(result, best.result) > 0)) best = { order, result }
    }
    return best?.order
  }
  if (keys.length <= EXHAUSTIVE_SEQUENCE) return strongest(permutations(keys))
  let placed: string[] | undefined
  for (const next of keys.slice(1)) {
    const chosen = strongest(insertions(placed ?? [keys[0]!], next))
    if (!chosen) break
    placed = chosen
  }
  return placed
}

/**
 * Positive when `left` is the better attack, then takes more free wargear, then changes fewer choices from the start, then is cheaper, so
 * a tie never strips wargear the player chose or spends points.
 */
export function compareLoadouts(left: RankedLoadout, right: RankedLoadout) {
  const free = left.freeAdditions ?? 0
  return (
    // Rankings compare only with each other: a loadout the simulator scored, rather than a search, has only its result.
    (left.ranking && right.ranking ? compareOutcomes(left.ranking, right.ranking) : compareOutcomes(left.result, right.result)) ||
    free - (right.freeAdditions ?? 0) ||
    (right.changes ?? 0) - (left.changes ?? 0) ||
    (free ? (right.wargearPoints ?? 0) - (left.wargearPoints ?? 0) : 0)
  )
}
type RankedLoadout = Pick<OptimizedLoadout, 'result' | 'ranking' | 'freeAdditions' | 'wargearPoints' | 'changes'>

export function loadoutChanges(candidate: LoadoutCandidate, start: LoadoutCandidate) {
  const before = start.wargear ?? {}
  const after = candidate.wargear ?? {}
  return [...new Set([...Object.keys(before), ...Object.keys(after)])].filter((key) => before[key] !== after[key]).length
}

/** Alone, on the `models` that carry it or on one when none does; `best` marks the strongest of one weapon's profiles. */
export type ProfileOdds = { phase: CombatPhase; result: CombatResult; models: number; best: boolean; bestBy?: OutcomePriority }

export function loadoutProfileOdds(space: LoadoutSpace, scoring: LoadoutScoring) {
  const member = loadoutMember(scoring)
  const held = new Map(member.sheet.profiles.filter(isWeaponProfile).map((profile) => [profile.id, profile.count ?? 0]))
  const weapons = byId([...member.sheet.profiles.filter(isWeaponProfile), ...space.weapons])
  const eligibleModes = weaponModesOf([...weapons.values()], heldWeaponAbilities(member.sheet.abilities))
  const sheet = {
    ...member.sheet,
    profiles: [
      ...member.sheet.profiles.filter((profile) => !isWeaponProfile(profile)),
      ...eligibleModes([...weapons.keys()]).map((id) => ({ ...weapons.get(id)!, count: held.get(id) || 1 })),
    ],
  }
  // A model can carry two of one weapon, so its bearers are counted rather than the weapons.
  const bearers = (profile: Datasheet['profiles'][number]) =>
    space.carriers.reduce((total, carrier) => total + Math.min(carrier.models, carriedCount(carrier, profile)), 0) || 1
  const odds = new Map<string, ProfileOdds>()
  for (const phase of COMBAT_PHASES) {
    const setup = scoring.phases[phase]
    if (!setup) continue
    const inputs = combatWeaponInputs(
      // A leader's odds count the bodyguard's models too, for its changes made per so many models in the unit.
      {
        ...member,
        sheet,
        carriers: space.carriers,
        companions: scoring.companions,
        unitModels: (scoring.companions ?? []).reduce((total, companion) => total + companion.models, scoring.models),
      },
      scoring.opponent,
      phase,
      setup.target,
      setup.options,
      setup.adjustment,
      scoring.preferences,
    )
    for (const { profile, input } of inputs) {
      try {
        odds.set(profile.id, { phase, result: calculateCombat(input), models: bearers(profile), best: false })
      } catch {
        // A profile the calculation refuses has no odds to show.
      }
    }
    for (const modes of groupBy(inputs, ({ profile }) => wargearKey(profile.name)).values()) {
      const scored = modes.flatMap(({ profile }) => (odds.get(profile.id) ? [odds.get(profile.id)!] : []))
      const top = scored.toSorted((left, right) => compareOutcomes(right.result, left.result))
      if (top.length > 1 && compareOutcomes(top[0]!.result, top[1]!.result) > 0) {
        top[0]!.best = true
        top[0]!.bestBy = outcomePriority(top[0]!.result, top[1]!.result)
      }
    }
  }
  return odds
}

export type LoadoutScoring = {
  memberIndex?: number
  carriers?: CombatAttacker['carriers']
  sequenceError?: string
  ruleChoices?: Readonly<Record<string, number>>
  sheet: Datasheet
  models: number
  companions?: CombatAttacker['companions']
  rules: CombatAttacker['rules']
  opponent: CombatOpponent
  preferences: Readonly<Record<string, string>>
  excluded: Readonly<Record<CombatPhase, readonly string[]>>
  phases: LoadoutPhases
  /** The opponent once shooting destroys members whose defences the rest of its unit shared (`CombatAfterLosses`). */
  afterLosses?: readonly { units: string[]; opponent: CombatOpponent; phases: LoadoutPhases }[]
  /** The sides as a shoot-then-fight sequence applies a rule used in one phase (`ruleInSequence`), for a combined search. */
  sequence?: LoadoutSides
}
export type LoadoutSides = Pick<LoadoutScoring, 'rules' | 'opponent' | 'phases' | 'afterLosses'>
type LoadoutPhases = Record<CombatPhase, { target: CombatInput['target']; options: CombatOptions; adjustment: WeaponAdjustment } | null>

function loadoutMember(scoring: LoadoutScoring): CombatAttacker {
  const member = scoring.memberIndex
    ? scoring.companions?.[scoring.memberIndex - 1]
    : {
        sheet: scoring.sheet,
        models: scoring.models,
        rules: scoring.rules,
        carriers: scoring.carriers ?? [],
      }
  if (!member) throw new Error('The unit member could not be loaded.')
  return member
}

function loadoutScorer(space: LoadoutSpace, scoring: LoadoutScoring) {
  const results = new Map<string, CombatResult | null>()
  const calculate = (input: CombatInput | null) => {
    if (!input) return null
    return remember(results, JSON.stringify(input), () => {
      try {
        return calculateCombat(input)
      } catch {
        return null
      }
    })
  }
  const inputs = (carriers: readonly CombatCarrier[]) => {
    const member = loadoutMember(scoring)
    const changed = { ...member, sheet: loadoutSheet(member.sheet, space.weapons, carriers), carriers }
    const attacks = combatAttacks(
      scoring.memberIndex
        ? {
            ...loadoutMember({ ...scoring, memberIndex: 0 }),
            companions: scoring.companions?.map((entry, index) => (index === scoring.memberIndex! - 1 ? changed : entry)),
          }
        : { ...changed, companions: scoring.companions },
      scoring.opponent,
      scoring.preferences,
      scoring.excluded,
    )
    const input = (phase: CombatPhase) => {
      const setup = scoring.phases[phase]
      return setup ? combatAttackInput(attacks[phase], setup.target, setup.options, setup.adjustment) : null
    }
    return { ranged: input('ranged'), melee: input('melee') }
  }
  return {
    inputs,
    score: (carriers: readonly CombatCarrier[]): LoadoutScore => {
      const { ranged, melee } = inputs(carriers)
      return { ranged: calculate(ranged), melee: calculate(melee) }
    },
  }
}

/** For the phases its choice affects. */
export type OptionEstimate = {
  step: LoadoutOption['step']
  phases: Partial<Record<CombatPhase, { result: CombatResult; best: boolean; bestBy?: OutcomePriority }>>
}

export const estimateKey = (group: string, entry: string) => `${group}|${entry}`

/** A choice whose options all resolve alike in a phase, such as a melee weapon when shooting, says nothing about that phase. */
export function optionEstimates(
  choices: readonly (readonly (Omit<LoadoutOption, 'carriers'> & { score: LoadoutScore })[])[],
  now: LoadoutScore,
) {
  const found = new Map<string, OptionEstimate>()
  for (const options of choices)
    for (const { group, entry, step, score } of options) {
      const phases: OptionEstimate['phases'] = {}
      for (const phase of COMBAT_PHASES) {
        const result = score[phase]
        const before = now[phase]
        const results = options.flatMap((other) => (other.score[phase] ? [other.score[phase]] : []))
        if (!result || !before || !results.some((other) => compareOutcomes(other, before) !== 0)) continue
        const top = results.reduce((best, candidate) => (compareOutcomes(candidate, best) > 0 ? candidate : best))
        const runnerUp = results
          .filter((candidate) => compareOutcomes(top, candidate) > 0)
          .reduce<CombatResult | undefined>(
            (best, candidate) => (!best || compareOutcomes(candidate, best) > 0 ? candidate : best),
            undefined,
          )
        const best = compareOutcomes(result, top) === 0
        phases[phase] = { result, best, bestBy: best && runnerUp ? outcomePriority(top, runnerUp) : undefined }
      }
      if (Object.keys(phases).length) found.set(estimateKey(group, entry), { step, phases })
    }
  return found
}

/**
 * A phase whose current carriers do not reproduce the matchup's own attack, `expected`, would compare a different unit, so its options
 * get no estimate.
 */
export function loadoutOdds(space: LoadoutSpace, scoring: LoadoutScoring, expected: Record<CombatPhase, CombatInput | null>) {
  const scorer = loadoutScorer(space, scoring)
  const inputs = scorer.inputs(space.carriers)
  const score = scorer.score(space.carriers)
  const now = Object.fromEntries(
    COMBAT_PHASES.map((phase) => [phase, JSON.stringify(inputs[phase]) === JSON.stringify(expected[phase]) ? score[phase] : null]),
  ) as LoadoutScore
  const choices = space.choices.map((options) => options.map(({ carriers, ...option }) => ({ ...option, score: scorer.score(carriers) })))
  return { estimates: optionEstimates(choices, now), profiles: loadoutProfileOdds(space, scoring) }
}

class SearchLimit extends Error {
  constructor() {
    super('The full search could not finish. The best loadout found so far has been kept.')
  }
}

type Scored = { loadout: OptimizedLoadout; inputs: [CombatInput[], CombatAfterLosses[]]; ordered?: () => Scored['inputs'] }

/** As many as one call may work out (`SearchLimit`). */
const MAX_OUTCOMES = 20_000
/** Keyed by everything an outcome was calculated from, so a caller of many small calls repeats few. */
export const loadoutMemo = (outcomes = MAX_OUTCOMES) => ({
  results: new RecentlyUsed<string, CombatResult>(outcomes),
  openings: combatOpenings(),
})

export function optimizeLoadout(
  space: LoadoutCandidates,
  requested: LoadoutScoring,
  mode: LoadoutOptimizationMode = 'combined',
  maxWork?: number,
  { results, openings } = loadoutMemo(),
  /** A caller that ranks many calls' bests needs none calculated again as the simulator fields it. */
  reported = true,
): LoadoutOptimization {
  if (mode === 'combined' && requested.sequenceError) throw new Error(requested.sequenceError)
  // A combined search reads each rule as the sequence applies it, so a once-per-battle save holds in its phase alone.
  const sequenced = mode === 'combined'
  const scoring = sequenced && requested.sequence ? { ...requested, ...requested.sequence } : requested
  const phases = mode === 'combined' ? COMBAT_PHASES : [mode]
  let best: Scored | undefined
  let skipped = 0
  let reason: string | undefined
  let work = 0
  let retainedBytes = 0
  for (const candidate of space.candidates) {
    try {
      const found = optimizeCandidate(candidate)
      if (found && (!best || compareLoadouts(found.loadout, best.loadout) > 0)) best = found
    } catch (error) {
      if (error instanceof SearchLimit) throw error
      skipped++
      reason ??= error instanceof Error ? error.message : String(error)
    }
  }
  if (!best) return { skipped, reason }
  // Only the loadout reported pays for its uncapped means and best attack order; it keeps the outcome it won by, so bests of several
  // chunks compare as one chunk would.
  const { wipe, meanKills, meanDamage } = best.loadout.result
  const outcome = reported ? calculate(...(best.ordered?.() ?? best.inputs), true) : best.loadout.result
  return { best: { ...best.loadout, result: outcome, ranking: { wipe, meanKills, meanDamage } }, skipped, reason }

  function calculate(inputs: CombatInput[], meleeAfterLosses: CombatAfterLosses[], uncapped: boolean) {
    return mode === 'combined'
      ? calculateCombatSequence(inputs, maxWork, [[], meleeAfterLosses], { uncapped, openings })
      : calculateCombatSequence([inputs[0]!], maxWork, [], { uncapped, openings })
  }

  function optimizeCandidate(candidate: LoadoutCandidate): Scored | undefined {
    let top: Scored | undefined
    const members = candidate.members.map((member) => ({
      sheet: member.sheet,
      carriers: member.carriers,
      models: member.models,
      rules: activeCombatRules(member.rules, scoring.ruleChoices ?? {}).map((rule) => (sequenced ? ruleInSequence(rule) : rule)),
    }))
    const attacker = { ...members[0]!, companions: members.slice(1) }
    if (!members.length) throw new Error('The attached unit could not be loaded.')
    // One member's choices multiply the others', so the search asks about each member's own few over and over.
    const against = new Map<CombatOpponent, { sheets: ReturnType<typeof attackerRuleProfiles>; held: CombatAttacksHeld }>()
    const attacksOn = (opponent: CombatOpponent, preferences: Record<string, string>) => {
      const { sheets, held } = remember(against, opponent, () => ({ sheets: attackerRuleProfiles(attacker, opponent), held: new Map() }))
      return combatAttacks(attacker, opponent, preferences, scoring.excluded, sheets, held)
    }
    for (const phase of phases) {
      const setup = scoring.phases[phase]
      if (!setup) continue
      const sameDefences =
        JSON.stringify(combatRuleDefences(setup.target, [], phase, scoring.rules)) ===
        JSON.stringify(combatRuleDefences(setup.target, [], phase, attacker.rules))
      const sameOptions =
        members.length > 1 ||
        JSON.stringify(combatRuleOptions(scoring.rules ?? [], 'attacker', phase, scoring.opponent.keywords)) ===
          JSON.stringify(combatRuleOptions(attacker.rules, 'attacker', phase, scoring.opponent.keywords))
      if (!sameDefences || !sameOptions) throw new Error('Some loadouts change unit-wide rules. Optimization could not finish.')
    }
    const phaseInputs = (attacks: ReturnType<typeof combatAttacks>, setups: LoadoutPhases) =>
      phases.map((phase) => {
        const setup = setups[phase]
        const attack = attacks[phase]
        if (!setup || !attack.base)
          throw new Error(`${attack.plan.errors[0] ?? 'Some loadouts contain unsupported rules.'} Optimization could not finish.`)
        return (
          combatAttackInput(attack, setup.target, setup.options, setup.adjustment) ?? {
            target: setup.target,
            weapons: [],
            options: setup.options,
          }
        )
      })
    const scenario = (preferences: Record<string, string>, attacks = attacksOn(scoring.opponent, preferences)): Scored['inputs'] => [
      phaseInputs(attacks, scoring.phases),
      mode === 'combined'
        ? (scoring.afterLosses ?? []).map(({ units, opponent, phases: setups }) => ({
            units,
            input: phaseInputs(attacksOn(opponent, preferences), setups)[1]!,
          }))
        : [],
    ]
    const search = (preferences: Record<string, string>, chosen: ReadonlySet<string>) => {
      if (++work > 100_000) throw new SearchLimit()
      const attacks = attacksOn(scoring.opponent, preferences)
      const choice = phases
        .flatMap((phase) => attacks[phase].plan.choices)
        .find((entry) => !chosen.has(entry.key) && !entry.key.endsWith(':one-shot') && entry.key !== SHOOTING_TYPE_KEY)
      if (choice) {
        for (const option of choice.options) search({ ...preferences, [choice.key]: option.value }, new Set([...chosen, choice.key]))
        return
      }
      const [inputs, meleeAfterLosses] = scenario(preferences, attacks)
      const key = JSON.stringify([mode, inputs, meleeAfterLosses])
      let result = results.get(key)
      if (!result) {
        retainedBytes += key.length * 2
        if (results.size >= MAX_OUTCOMES || retainedBytes > 32 * 1024 * 1024) throw new SearchLimit()
        result = calculate(inputs, meleeAfterLosses, false)
        results.set(key, result)
      }
      if (!top || compareOutcomes(result, top.loadout.result) > 0)
        top = {
          loadout: {
            picks: candidate.members.map(({ pickIndex, pick }) => ({ pickIndex, pick })),
            preferences,
            result,
            ...(candidate.freeAdditions ? { freeAdditions: candidate.freeAdditions, wargearPoints: candidate.wargearPoints ?? 0 } : {}),
            ...(candidate.changes ? { changes: candidate.changes } : {}),
          },
          inputs: [inputs, meleeAfterLosses],
        }
    }
    // The order the matchup searched for the start's loadout is not this loadout's.
    search(withoutAttackOrder(scoring.preferences), new Set())
    if (top) {
      const found = top
      found.ordered = () => {
        const preferences = { ...found.loadout.preferences }
        phases.forEach((phase, at) => {
          const setup = scoring.phases[phase]
          const keys = attacksOn(scoring.opponent, preferences)[phase].sequence
          if (!setup || keys.length < 2) return
          const order = bestAttackOrder(keys, (tried) => {
            try {
              const input = scenario({ ...preferences, [sequenceKey(phase)]: sequencePreference(tried) })[0][at]!
              // The uncapped means break ties between orders, as in the matchup's search.
              return calculateCombatSequence([input], maxWork)
            } catch {
              return undefined
            }
          })
          if (order) preferences[sequenceKey(phase)] = sequencePreference(order)
        })
        return scenario(preferences)
      }
    }
    return top
  }
}
