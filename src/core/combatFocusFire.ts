import type { CombatInput, CombatPhase, CombatResult } from './combat'
import { combineAttackAdjustments, type CombatAdjustments } from './combatAdjustments'
import { focusFireSteps, type CombatantSnapshot, type CombatRequest, type FocusFireAttack } from './combatMatchup'
import { combatRuleChoices, combatRuleKey, combatRuleOptions, ruleInSequence, woundsRemainingRange, type CombatRule } from './combatRules'
import { combatUnitKeywords } from './combatUnit'

/** In turn order. */
const PHASES = [
  ['ranged', 'shooting'],
  ['melee', 'melee'],
] as const

/** Kept beside its snapshot, which alone no longer tells rules and choices apart. */
export type FocusFireSide = {
  name?: string
  snapshot: CombatantSnapshot
  rules: readonly CombatRule[]
  /** By `combatRuleKey`, 0 for off. */
  choices: Readonly<Record<string, number>>
}
export type FocusFireTurn = { side: FocusFireSide; phase: CombatPhase; adjustments: CombatAdjustments }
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

/** A turn shoots before it fights, and a Command Re-roll or a Stratagem is used once per phase. */
export function focusFireOrderProblems(attacks: readonly FocusFireTurn[]) {
  const problems: string[] = []
  const firstMelee = attacks.findIndex((attack) => attack.phase === 'melee')
  const lateShot = firstMelee < 0 ? -1 : attacks.findIndex((attack, at) => at > firstMelee && attack.phase === 'ranged')
  if (lateShot >= 0)
    problems.push(
      `Attacker ${lateShot + 1} shoots after attacker ${firstMelee + 1} fights, but a turn's Shooting phase comes before its Fight phase: list every shooting attacker first.`,
    )
  for (const [phase, name] of PHASES) {
    const steps = stepsIn(attacks, phase)
    const spent = steps.map((at) => commandRerolls(attacks[at]!.adjustments, phase))
    if (spent.filter((step) => step.attacker).length > 1)
      problems.push(`The attacking army's Command Re-roll is used once per ${name} phase, so give it to one ${name} attacker.`)
    if (spent.filter((step) => step.defender).length > 1)
      problems.push(`The defender's Command Re-roll is used once per ${name} phase, so give it against one ${name} attacker.`)
    const used = new Map<string, number>()
    for (const at of steps) {
      const { rules, choices } = attacks[at]!.side
      const stratagems = rules.filter((rule) => rule.scope === 'stratagem' && (choices[combatRuleKey(rule)] ?? 0) > 0)
      for (const rule of new Set(stratagems.map((stratagem) => stratagem.name))) used.set(rule, (used.get(rule) ?? 0) + 1)
    }
    for (const [stratagem, count] of used)
      if (count > 1) problems.push(`${stratagem} is used once per ${name} phase, so choose it for one ${name} attacker.`)
  }
  return problems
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
    const states = combatRuleChoices(rule).filter((choice) => woundsRemainingRange(choice.label))
    if (states.some((choice) => choice.effects.some((effect) => effect.role === 'defender')))
      problems[1]!.push(
        `${rule.source}'s ${rule.name} changes how it defends as it loses wounds, which the simulator cannot yet follow from one attacker to the next.`,
      )
  }
  const defenceRules = (defender.snapshot.rules ?? []).map(ruleInSequence)
  // The compiled rule keeps no duration, and most defensive Stratagems last until one attacking unit has finished; 0 leaves the Stratagem
  // unused.
  const stratagems = defender.rules.flatMap((rule) => {
    const chosen = rule.scope === 'stratagem' ? combatRuleChoices(rule)[(defender.choices[combatRuleKey(rule)] ?? 0) - 1] : undefined
    return chosen ? [{ name: rule.name, effects: chosen.effects }] : []
  })
  for (const [phase, name] of PHASES) {
    const steps = stepsIn(attacks, phase)
    for (const stratagem of stratagems)
      if (steps.length > 1 && stratagem.effects.some((effect) => effect.role === 'defender' && effect.phases.includes(phase)))
        problems[steps[1]!]!.push(
          `${stratagem.name} is used against one attacking unit, and the simulator cannot tell which ${name} attacker it is used against.`,
        )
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
        `${defender.name ?? 'The defender'} can change the Damage of an attack to 0 only so many times per ${name} phase, and the simulator cannot follow how many are left from one ${name} attacker to the next.`,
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
