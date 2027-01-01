import type { CombatInput, CombatPhase, CombatResult } from './combat'
import { combineAttackAdjustments, type CombatAdjustments } from './combatAdjustments'
import { focusFireSteps, type CombatantSnapshot, type CombatRequest, type FocusFireAttack } from './combatMatchup'
import {
  combatRuleChoices,
  combatRuleKey,
  combatRuleOptions,
  damageStateOf,
  ruleInSequence,
  type CombatRule,
  type CombatRuleEffect,
} from './combatRules'
import { combatUnitKeywords } from './combatUnit'

/** In turn order. */
const PHASES = [
  ['ranged', 'shooting'],
  ['melee', 'melee'],
] as const
const PHASE_NAMES = Object.fromEntries(PHASES) as Record<CombatPhase, string>
const COMMAND_REROLL = { name: 'Command Re-roll', vsDataId: 'core.command-re-roll' }

/** Kept beside its snapshot, which alone no longer tells rules and choices apart. */
export type FocusFireSide = {
  name?: string
  snapshot: CombatantSnapshot
  rules: readonly CombatRule[]
  /** By `combatRuleKey`, 0 for off. */
  choices: Readonly<Record<string, number>>
}
export type FocusFireTurn = {
  side: FocusFireSide
  phase: CombatPhase
  adjustments: CombatAdjustments
  /** Identifies one roster entry when its shooting and fighting steps are projected separately. */
  attackerKey?: string
}
export type FocusFireStep = FocusFireTurn & Omit<FocusFireAttack, 'attacker'>

function commandRerolls(adjustments: CombatAdjustments, phase: CombatPhase) {
  // The phase's own choice replaces the shared one, as the calculation combines them.
  const { commandReroll } = combineAttackAdjustments(adjustments.all ?? {}, adjustments[phase] ?? {})
  return {
    attacker: Boolean(commandReroll && commandReroll !== 'save'),
    defender: Boolean(adjustments.target?.commandReroll) || commandReroll === 'save',
  }
}

const stepsIn = (attacks: readonly { phase: CombatPhase }[], phase: CombatPhase) =>
  attacks.flatMap((attack, at) => (attack.phase === phase ? [at] : []))

function stratagemUse(rule: Pick<CombatRule, 'name' | 'vsDataId' | 'stratagem'>) {
  return { id: rule.vsDataId, name: rule.name, limit: rule.stratagem?.limit ?? 'phase' }
}
type StratagemUse = ReturnType<typeof stratagemUse>

/** VS Data's `using-stratagems` record limits the same card. An older rule without a record still matches by name. */
const sameStratagem = (left: StratagemUse, right: StratagemUse) => (left.id && right.id ? left.id === right.id : left.name === right.name)

const commandRerollRule = (side: Pick<FocusFireSide, 'rules'> | undefined) =>
  side?.rules.find(({ vsDataId }) => vsDataId === COMMAND_REROLL.vsDataId) ?? COMMAND_REROLL

const chosenStratagems = ({ rules, choices }: FocusFireSide) =>
  rules.filter((rule) => rule.scope === 'stratagem' && (choices[combatRuleKey(rule)] ?? 0) > 0)

/** A turn shoots before it fights, and each side spends a Stratagem within its record's limit. */
export function focusFireOrderProblems(attacks: readonly FocusFireTurn[], defender?: Pick<FocusFireSide, 'rules'>) {
  const problems: string[] = []
  const firstMelee = attacks.findIndex((attack) => attack.phase === 'melee')
  const lateShot = firstMelee < 0 ? -1 : attacks.findIndex((attack, at) => at > firstMelee && attack.phase === 'ranged')
  if (lateShot >= 0)
    problems.push(
      `Attacker ${lateShot + 1} shoots after attacker ${firstMelee + 1} fights, but a turn's Shooting phase comes before its Fight phase: list every shooting attacker first.`,
    )
  type Use = { rule: StratagemUse; attacker: FocusFireSide | string; phase: CombatPhase; choice: number; at: number }
  const spent: Record<'attacker' | 'defender', Use[]> = { attacker: [], defender: [] }
  for (const [at, { side, phase, adjustments, attackerKey }] of attacks.entries()) {
    const attacker = attackerKey ?? side
    const rerolled = commandRerolls(adjustments, phase)
    const spend = (rule: StratagemUse, position: 'attacker' | 'defender', choice: number) => {
      const { id, name, limit } = rule
      const earlier = spent[position].filter((entry) => sameStratagem(entry.rule, rule))
      if (earlier.some((entry) => entry.at === at)) return
      const command = id === COMMAND_REROLL.vsDataId
      // When one unit shoots and fights, its selected effect can come from the same earlier use.
      const sameUse = (prior: Use) => !command && prior.attacker === attacker && prior.phase !== phase && prior.choice === choice
      const prior = earlier.find(
        (entry) => !sameUse(entry) && (covers(limit, entry.phase === phase) || covers(entry.rule.limit, entry.phase === phase)),
      )
      spent[position].push({ rule, attacker, phase, choice, at })
      if (!prior) return
      const phaseName = PHASE_NAMES[phase]
      const checked = covers(limit, prior.phase === phase) ? limit : prior.rule.limit
      const period = checked === 'phase' ? `${phaseName} phase` : checked === 'battle-round' ? 'battle round' : checked
      const oneAttacker = checked === 'phase' ? `${phaseName} attacker` : 'attacker'
      const whose = position === 'defender' ? "The defender's " : "The attacking army's "
      const assign = position === 'defender' ? 'give it against' : command ? 'give it to' : 'choose it for'
      problems.push(`${command ? whose : ''}${name} is used once per ${period}, so ${assign} one ${oneAttacker}.`)
    }
    if (rerolled.attacker) spend(stratagemUse(commandRerollRule(side)), 'attacker', 0)
    if (rerolled.defender) spend(stratagemUse(commandRerollRule(defender)), 'defender', 0)
    for (const rule of chosenStratagems(side)) spend(stratagemUse(rule), 'attacker', side.choices[combatRuleKey(rule)]!)
  }
  return [...new Set(problems)]
}

const covers = (limit: StratagemUse['limit'], samePhase: boolean) => limit !== 'unlimited' && (limit !== 'phase' || samePhase)

function lastsThroughPhase(lasts: CombatRuleEffect['lasts']): boolean {
  switch (lasts) {
    case 'phase':
    case 'turn':
    case 'next-command-phase':
    case 'next-own-command-phase':
    case 'next-own-turn':
    case 'battle':
      return true
    default:
      return false
  }
}

/**
 * By the attacker it stops: rules that follow the defender's wounds, or a single re-roll or a change of an attack's Damage to 0 it can
 * spend once in a phase, can't be carried between several attackers.
 */
function carryProblems(
  attacks: readonly FocusFireTurn[],
  defender: FocusFireSide,
  sequenceError: string | undefined,
  inputs: readonly (CombatInput | null)[],
) {
  const problems = attacks.map((): string[] => [])
  if (attacks.length < 2) return problems
  if (sequenceError) problems[1]!.push(sequenceError)
  for (const rule of defender.rules) {
    const states = combatRuleChoices(rule).filter((choice) => damageStateOf(choice))
    if (states.some((choice) => choice.effects.some((effect) => effect.role === 'defender')))
      problems[1]!.push(
        `${rule.source}'s ${rule.name} changes how it defends as it loses wounds, which the simulator cannot yet follow from one attacker to the next.`,
      )
  }
  const defenceRules = (defender.snapshot.rules ?? []).map(ruleInSequence)
  const stratagems = chosenStratagems(defender).flatMap((rule) => {
    const chosen = combatRuleChoices(rule)[defender.choices[combatRuleKey(rule)]! - 1]
    if (!chosen) return []
    const active = ruleInSequence({ name: rule.name, effects: chosen.effects, usedIn: chosen.usedIn })
    const legacyDuration = rule.stratagem?.duration || chosen.lasts || chosen.usedIn
    const enemy = rule.stratagem?.target === 'enemy'
    const knownFriendly = rule.stratagem?.target === 'friendly' && !rule.stratagem.targetIncomplete
    const effects = active.effects
      .filter((effect) => effect.role === 'defender')
      .map(({ phases, lasts }) => ({
        phases,
        withinPhase: lasts === undefined ? !enemy && Boolean(legacyDuration) : knownFriendly && lastsThroughPhase(lasts),
        checkPhaseChange: lasts !== undefined && (!knownFriendly || lasts === 'phase' || !lastsThroughPhase(lasts)),
      }))
    return [{ name: rule.name, effects }]
  })
  for (const [phase, name] of PHASES) {
    const steps = stepsIn(attacks, phase)
    if (steps.length)
      for (const stratagem of stratagems) {
        const applicable = stratagem.effects.filter((effect) => effect.phases.includes(phase))
        if (!applicable.length) continue
        const first = steps[0]!
        const crossesPhases = applicable.some(
          (effect) =>
            effect.checkPhaseChange &&
            attacks.slice(0, first).some((attack) => attack.phase !== phase && effect.phases.includes(attack.phase)),
        )
        const refused = crossesPhases ? first : applicable.some((effect) => !effect.withinPhase) ? steps[1] : undefined
        if (refused !== undefined)
          problems[refused]!.push(
            crossesPhases
              ? `The simulator cannot carry ${stratagem.name} into the ${name} phase without knowing when it was used.`
              : `${stratagem.name} is used against one attacking unit, and the simulator cannot tell which ${name} attacker it is used against.`,
          )
      }
    const rerolls = steps.some(
      (at) => combatRuleOptions(defenceRules, 'defender', phase, combatUnitKeywords(attacks[at]!.side.snapshot)).singleRerolls?.length,
    )
    if (steps.length > 1 && rerolls)
      problems[steps[1]!]!.push(
        `${defender.name ?? 'The defender'} re-rolls one roll once per ${name} phase, and the simulator cannot tell which ${name} attacker it is spent against.`,
      )
    // The first attacker it holds against has every use of it still to meet.
    const zeroing = steps.filter((at) => inputs[at]?.weapons.length && inputs[at].target.groups.some((group) => group.zeroDamage?.length))
    if (zeroing.length > 1)
      problems[zeroing[1]!]!.push(
        `${defender.name ?? 'The defender'} can change the Damage of an attack to 0 only so many times, and the simulator cannot follow how many are left from one ${name} attacker to the next.`,
      )
  }
  return problems
}

/**
 * Fire Overwatch shoots in the opponent's Movement phase, when no other unit shoots; units with no attacks there don't count, and any may
 * fight afterwards.
 */
function overwatchProblems(attacks: readonly FocusFireTurn[], inputs: readonly (CombatInput | null)[]) {
  const shooting = stepsIn(attacks, 'ranged').filter((at) => inputs[at]?.weapons.length || inputs[at]?.mortalWounds?.length)
  const overwatch = shooting.find((at) => inputs[at]!.options.snapShooting)
  if (overwatch === undefined || shooting.length < 2) return null
  const name = attacks[overwatch]!.side.name ?? `Attacker ${overwatch + 1}`
  return {
    at: shooting[1]!,
    reason: `${name} uses Fire Overwatch, which shoots in the opponent's Movement phase, so no other unit can shoot in the same calculation. The others can still fight in melee.`,
  }
}

/** `steps` covers those before the first that cannot be calculated. */
export function focusFireSequence(defender: FocusFireSide, attacks: readonly FocusFireStep[], allocation?: readonly string[]) {
  const steps = focusFireSteps(
    defender.snapshot,
    attacks.map(({ side, ...attack }) => ({ ...attack, attacker: side.snapshot })),
    allocation,
  )
  const inputs = steps.map(({ input }) => input)
  const carried = carryProblems(attacks, defender, steps[0]?.matchup.sequenceError, inputs)
  const overwatch = overwatchProblems(attacks, inputs)
  if (overwatch) carried[overwatch.at]!.push(overwatch.reason)
  const refusals = steps.map(({ matchup, input }, at) => {
    const plan = matchup.plans[attacks[at]!.phase]
    const reasons = [...(matchup.target?.error ? [matchup.target.error] : []), ...(plan?.errors ?? []), ...carried[at]!]
    return reasons.length || input ? reasons : ['This phase could not be built.']
  })
  const firstRefused = refusals.findIndex((reasons) => reasons.length)
  const calculable = steps.slice(0, firstRefused < 0 ? steps.length : firstRefused)
  const request: CombatRequest | null = calculable.length
    ? {
        ranged: null,
        melee: null,
        steps: {
          inputs: calculable.map((step) => step.input!),
          afterLosses: calculable.map((step, at) => (at ? step.afterLosses : undefined)),
        },
      }
    : null
  return { steps, refusals, request }
}

/**
 * Each attacker's part given that the steps before it already attacked; `attackers` names the attacker of each result, and together they
 * make the last one's.
 */
export function focusFireShares(results: readonly Pick<CombatResult, 'meanDamage' | 'meanKills'>[], attackers: readonly number[]) {
  const shares = Array.from({ length: Math.max(0, ...attackers.map((attacker) => attacker + 1)) }, () => ({ damage: 0, kills: 0 }))
  results.forEach((result, step) => {
    const share = shares[attackers[step]!]!
    share.damage += result.meanDamage - (results[step - 1]?.meanDamage ?? 0)
    share.kills += result.meanKills - (results[step - 1]?.meanKills ?? 0)
  })
  return shares
}
