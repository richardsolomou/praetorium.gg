import { z } from 'zod'
import { inRange, type CombatPhase, type CombatResult, type CombatWorkBudget } from '../core/combat'
import { combineAttackAdjustments, type CombatAdjustments } from '../core/combatAdjustments'
import { ignoredAdjustments, type IgnoredAdjustment } from '../core/combatAdjustmentEffects'
import {
  focusFireSteps,
  inSequence,
  noExclusions,
  resolveCombatRequest,
  strongestWeaponPreferences,
  type CombatAnswer,
  type FocusFireAttack,
} from '../core/combatMatchup'
import { keywordEffectsNotModelled } from '../core/combatProfiles'
import { combatRuleChoices, combatRuleKey, combatRuleOptions, ruleInSequence, woundsRemainingRange } from '../core/combatRules'
import { combatUnitKeywords } from '../core/combatUnit'
import { READ_ONLY_TOOL, structured, type AgentTools } from './agentTools'
import {
  COMBAT_TOOL_MAX_WORK,
  CombatRefusal,
  REFERENCE_UNAVAILABLE,
  combatant,
  combatOutcome,
  combatRefused,
  combatRuleSummary,
  rosterCorpora,
  savedRosters,
  simulateCombatInputSchema,
  type Combatant,
} from './combatTools'
import { publishedRevisions } from './referenceCorpus'
import { NO_PRIVATE_READER, type PrivateRosterReader } from './rosterSources'

/** Each attacker adds a weapon-choice search's matchups on the shared server, so a call takes a handful. */
export const MAX_FOCUS_FIRE_ATTACKERS = 6

const PHASES = { shooting: 'ranged', melee: 'melee' } as const
const OVER_BUDGET =
  'This sequence takes more work than one call may spend. Name fewer attackers, or set weaponModes so fewer weapon choices are searched.'
const PHASE_NAMES = { ranged: 'shooting', melee: 'melee' } as const

const attackSchema = z.object({
  attacker: simulateCombatInputSchema.shape.attacker,
  phase: z
    .enum(['shooting', 'melee'])
    .describe('Whether this attacker shoots or fights. Every shooting attacker comes before every melee one, as in a turn.'),
  modifiers: simulateCombatInputSchema.shape.modifiers,
  weaponModes: simulateCombatInputSchema.shape.weaponModes,
})
const focusFireInputSchema = z.object({
  attackers: z
    .array(attackSchema)
    .min(1)
    .max(MAX_FOCUS_FIRE_ATTACKERS)
    .describe(
      'The attacking units in the order they attack, each a simulate_combat attacker with its own phase, modifiers and weaponModes.',
    ),
  defender: simulateCombatInputSchema.shape.defender,
})
type FocusFireInput = z.infer<typeof focusFireInputSchema>

const round = (value: number) => Math.round(value * 10_000) / 10_000

/** What the attacks so far have done to the defender. */
const sofar = (result: CombatResult) => ({
  destroyedChance: round(result.wipe),
  expectedModelsDestroyed: round(result.meanKills),
  expectedWoundsLost: round(result.meanDamage),
})

/** Whether the adjustments spend the attacker's or the defender's Command Re-roll in `phase`. */
function commandRerolls(adjustments: CombatAdjustments, phase: CombatPhase) {
  // The phase's own choice replaces the shared one, as the calculation combines them.
  const { commandReroll } = combineAttackAdjustments(adjustments.all ?? {}, adjustments[phase] ?? {})
  return {
    attacker: Boolean(commandReroll && commandReroll !== 'save'),
    defender: Boolean(adjustments.target?.commandReroll) || commandReroll === 'save',
  }
}

/**
 * Why the attackers cannot attack in this order or with these resources: a turn shoots before it fights, and a
 * Command Re-roll or a Stratagem is used once per phase.
 */
function orderProblems(input: FocusFireInput, attackers: readonly Combatant[]) {
  const problems: string[] = []
  const firstMelee = input.attackers.findIndex((attack) => attack.phase === 'melee')
  const lateShot = firstMelee < 0 ? -1 : input.attackers.findIndex((attack, at) => at > firstMelee && attack.phase === 'shooting')
  if (lateShot >= 0)
    problems.push(
      `Attacker ${lateShot + 1} shoots after attacker ${firstMelee + 1} fights, but a turn's Shooting phase comes before its Fight phase: list every shooting attacker first.`,
    )
  for (const phase of ['shooting', 'melee'] as const) {
    const steps = input.attackers.flatMap((attack, at) => (attack.phase === phase ? [at] : []))
    const spent = steps.map((at) => commandRerolls(input.attackers[at]!.modifiers ?? {}, PHASES[phase]))
    if (spent.filter((step) => step.attacker).length > 1)
      problems.push(`The attacking army's Command Re-roll is used once per ${phase} phase, so give it to one ${phase} attacker.`)
    if (spent.filter((step) => step.defender).length > 1)
      problems.push(`The defender's Command Re-roll is used once per ${phase} phase, so give it against one ${phase} attacker.`)
    const used = new Map<string, number>()
    for (const at of steps) {
      const attacker = attackers[at]!
      const stratagems = attacker.rules.filter((rule) => rule.scope === 'stratagem' && (attacker.choices[combatRuleKey(rule)] ?? 0) > 0)
      for (const rule of new Set(stratagems.map((stratagem) => stratagem.name))) used.set(rule, (used.get(rule) ?? 0) + 1)
    }
    for (const [stratagem, count] of used)
      if (count > 1) problems.push(`${stratagem} is used once per ${phase} phase, so choose it for one ${phase} attacker.`)
  }
  return problems
}

/**
 * Why the defender's state cannot be carried from one attacker to the next, by the attacker it stops: rules that follow
 * its wounds, or a single re-roll it can spend once in a phase, against several attackers.
 */
function carryProblems(input: FocusFireInput, attackers: readonly Combatant[], defender: Combatant, sequenceError: string | undefined) {
  const problems = input.attackers.map((): string[] => [])
  if (input.attackers.length < 2) return problems
  if (sequenceError) problems[1]!.push(sequenceError)
  for (const rule of defender.rules) {
    const states = combatRuleChoices(rule).filter((choice) => woundsRemainingRange(choice.label))
    if (states.some((choice) => choice.effects.some((effect) => effect.role === 'defender')))
      problems[1]!.push(
        `${rule.source}'s ${rule.name} changes how it defends as it loses wounds, which the simulator cannot yet follow from one attacker to the next.`,
      )
  }
  const defenceRules = (defender.snapshot.rules ?? []).map(ruleInSequence)
  // The compiled rule keeps no duration, and most defensive Stratagems last until one attacking unit has finished.
  // A choice counts from 1, and 0 leaves the Stratagem unused.
  const stratagems = defender.rules.flatMap((rule) => {
    const chosen = rule.scope === 'stratagem' ? combatRuleChoices(rule)[(defender.choices[combatRuleKey(rule)] ?? 0) - 1] : undefined
    return chosen ? [{ name: rule.name, effects: chosen.effects }] : []
  })
  for (const phase of ['shooting', 'melee'] as const) {
    const steps = input.attackers.flatMap((attack, at) => (attack.phase === phase ? [at] : []))
    for (const stratagem of stratagems)
      if (steps.length > 1 && stratagem.effects.some((effect) => effect.role === 'defender' && effect.phases.includes(PHASES[phase])))
        problems[steps[1]!]!.push(
          `${stratagem.name} is used against one attacking unit, and the simulator cannot tell which ${phase} attacker it is used against.`,
        )
    const rerolls = steps.some(
      (at) => combatRuleOptions(defenceRules, 'defender', PHASES[phase], combatUnitKeywords(attackers[at]!.snapshot)).singleRerolls?.length,
    )
    if (steps.length > 1 && rerolls)
      problems[steps[1]!]!.push(
        `${defender.units[0]?.name ?? 'The defender'} re-rolls one roll once per ${phase} phase, and the simulator cannot tell which ${phase} attacker it is spent against.`,
      )
  }
  return problems
}

/** Modifiers for the phase this attacker does not attack in, which change nothing it does. */
function otherPhaseModifiers(adjustments: CombatAdjustments, phase: CombatPhase): IgnoredAdjustment[] {
  const other = phase === 'ranged' ? 'melee' : 'ranged'
  const reason = `This attacker attacks in ${PHASE_NAMES[phase]} only, so a ${PHASE_NAMES[other]} modifier changes nothing.`
  const active = (value: unknown) => value !== undefined && value !== false && value !== 0
  return [
    ...Object.entries(adjustments[other] ?? {}).map(([field, value]) => ({ modifier: `${other}.${field}`, value })),
    ...Object.entries(adjustments.weapons?.[other] ?? {}).map(([field, value]) => ({ modifier: `weapons.${other}.${field}`, value })),
  ].flatMap((leaf) => (active(leaf.value) ? [{ ...leaf, reason }] : []))
}

/**
 * The sides built, the defender first, each from the corpus of the rules version its saved roster stands on; or the
 * tool error naming every reason any of them cannot be.
 */
async function focusFireSides(input: FocusFireInput, reader: PrivateRosterReader) {
  const inputs = [input.defender, ...input.attackers.map((attack) => attack.attacker)]
  const read = await savedRosters(inputs, reader)
  if (read.error) return { error: read.error }
  const corpora = await rosterCorpora(read.rosters)
  if (!corpora) return { error: combatRefused([REFERENCE_UNAVAILABLE], 'unavailable') }
  const sides = await Promise.allSettled(
    inputs.map((side, at) => combatant(corpora[at]!, side, at ? 'attacker' : 'defender', undefined, read.rosters[at])),
  )
  const refusals = sides.flatMap((side) => {
    if (side.status === 'fulfilled') return []
    if (side.reason instanceof CombatRefusal) return [side.reason]
    throw side.reason
  })
  if (refusals.length)
    return {
      error: combatRefused(
        refusals.flatMap((refusal) => refusal.reasons),
        refusals[0]!.type,
      ),
    }
  const [defender, ...attackers] = sides.map((side) => (side as PromiseFulfilledResult<Combatant>).value)
  return { sides: { defender: defender!, attackers }, corpora }
}

/**
 * Several attackers against one defender in order, each meeting the exact distribution of models lost and wounds on the
 * damaged model the earlier ones leave. A step that cannot be calculated ends the sequence: the steps before it keep
 * their results, and the whole sequence's are left out rather than estimated.
 */
export async function simulateFocusFire(input: FocusFireInput, reader: PrivateRosterReader = NO_PRIVATE_READER) {
  // The sides share simulate_combat's schema, but the sequence fields every weapon; refuse rather than ignore the field.
  if (input.defender.excludedWeapons || input.attackers.some((attack) => attack.attacker.excludedWeapons))
    return combatRefused(
      ['simulate_focus_fire fields every weapon, so leave excludedWeapons off; use simulate_combat for a unit without a weapon.'],
      'validation',
    )
  const built = await focusFireSides(input, reader)
  if (!built.sides) return built.error
  const { defender, attackers } = built.sides
  const { corpora } = built
  const invalid = orderProblems(input, attackers)
  if (invalid.length) return combatRefused(invalid, 'validation')

  // One budget bounds the whole call: every attacker's weapon-choice search, then the sequence, takes from it, so more
  // attackers never multiply the work one call spends on the shared server. The searches run in order, so the budget is
  // spent in the order the attackers attack.
  const work: CombatWorkBudget = { each: COMBAT_TOOL_MAX_WORK, left: COMBAT_TOOL_MAX_WORK }
  const attacks: FocusFireAttack[] = []
  for (const [at, attack] of input.attackers.entries()) {
    const phase = PHASES[attack.phase]
    const adjustments = attack.modifiers ?? {}
    // Weapon choices are settled against the defender at the start, in this phase alone, with each rule used in one
    // phase as the steps apply it (`inSequence`), so a choice is the best against the defence its step meets.
    const preferences = await strongestWeaponPreferences(
      inSequence(attackers[at]!.snapshot),
      inSequence(defender.snapshot),
      { preferences: attack.weaponModes ?? {}, excluded: noExclusions(), allocation: [] },
      adjustments,
      async (requests) => requests.map((request) => (request[phase] ? resolveCombatRequest(request, work) : { ranged: null, melee: null })),
    )
    // A search that ran out of the call's work skipped options it could have calculated, so its choice is not the best.
    if (work.exhausted) return combatRefused([OVER_BUDGET], 'refused')
    attacks.push({ attacker: attackers[at]!.snapshot, phase, adjustments, preferences })
  }
  const steps = focusFireSteps(defender.snapshot, attacks)
  const carried = carryProblems(input, attackers, defender, steps[0]?.matchup.sequenceError)
  const refusals = steps.map(({ matchup, input: calculation }, at) => {
    const plan = matchup.plans[attacks[at]!.phase]
    const reasons = [...(matchup.target?.error ? [matchup.target.error] : []), ...(plan?.errors ?? []), ...carried[at]!]
    return reasons.length || calculation ? reasons : ['This phase could not be built.']
  })
  const firstRefused = refusals.findIndex((reasons) => reasons.length)
  const calculable = steps.slice(0, firstRefused < 0 ? steps.length : firstRefused)
  const calculated: NonNullable<CombatAnswer['steps']> = calculable.length
    ? resolveCombatRequest(
        {
          ranged: null,
          melee: null,
          steps: {
            inputs: calculable.map((step) => step.input!),
            afterLosses: calculable.map((step, at) => (at ? step.afterLosses : undefined)),
          },
        },
        work,
      ).steps!
    : { results: [] }
  if (work.exhausted) return combatRefused([OVER_BUDGET], 'refused')
  if (calculated.failed) refusals[calculated.failed.phase]!.push(calculated.failed.error)
  const stopped = refusals.findIndex((reasons) => reasons.length)

  const summaries = steps.map(({ matchup, input: calculation }, at) => {
    const { phase, adjustments } = attacks[at]!
    const attacker = attackers[at]!
    const plan = matchup.plans[phase]
    const weapons = (plan?.active ?? []).map((entry) => ({
      name: entry.profile.name,
      count: entry.count,
      ...(!entry.weapon || !calculation || inRange(entry.weapon, calculation.options) ? {} : { outOfRange: true }),
    }))
    // What the weapons' keywords do beyond the attacks calculated, as simulate_combat names it.
    const notModelled = [
      ...new Set(
        (plan?.active ?? []).flatMap((entry) =>
          keywordEffectsNotModelled(entry.profile).map(({ keyword, effect }) => `${entry.profile.name} [${keyword}]: ${effect}.`),
        ),
      ),
    ]
    const weaponModes = (plan?.choices ?? []).map((choice) => ({
      key: choice.key,
      label: choice.label,
      value: choice.value,
      options: choice.options,
    }))
    const ignoredModifiers = [
      ...ignoredAdjustments(adjustments, (scenarioPhase, changed) =>
        scenarioPhase === phase ? matchup.scenario(scenarioPhase, changed) : null,
      ),
      ...otherPhaseModifiers(adjustments, phase),
    ]
    const result = calculated.results[at]
    const noAttacks =
      calculation && !calculation.weapons.some((weapon) => inRange(weapon, calculation.options)) && !calculation.mortalWounds?.length
    const status = result
      ? { status: noAttacks ? ('no attacks' as const) : ('estimated' as const), sofar: sofar(result) }
      : refusals[at]!.length
        ? { status: 'refused' as const, reasons: refusals[at]! }
        : {
            status: 'not reached' as const,
            reasons: [`Attacker ${stopped + 1} could not be calculated, so what is left of the defender before this attacker is unknown.`],
          }
    return {
      phase: input.attackers[at]!.phase,
      attacker: {
        units: attacker.units,
        ...(attacker.nearby.length ? { nearby: attacker.nearby } : {}),
        ...combatRuleSummary(attacker, defender, adjustments),
      },
      defender: { notCalculated: combatRuleSummary(defender, attacker, adjustments).notCalculated },
      ...(ignoredModifiers.length ? { ignoredModifiers } : {}),
      ...status,
      weapons,
      weaponModes,
      ...(notModelled.length ? { notModelled } : {}),
    }
  })

  const defenderRules = new Map(
    attackers.flatMap((attacker, at) =>
      combatRuleSummary(defender, attacker, attacks[at]!.adjustments).rules.map((rule) => [rule.id, rule] as const),
    ),
  )
  const last = calculated.results.length === steps.length ? calculated.results.at(-1) : undefined
  const whole = last
    ? {
        status: 'estimated' as const,
        ...combatOutcome(last),
        modelsDestroyedChance: last.kills.map(round),
        woundsLostChance: last.damage.map(round),
      }
    : { status: 'refused' as const, reasons: [...new Set(refusals.flat())] }
  const documents = [defender, ...attackers].flatMap((side, at) =>
    side.units.flatMap((unit) => (unit.referenceId && corpora[at]!.byId.get(unit.referenceId)) || []),
  )
  const result = {
    defender: {
      units: defender.units,
      ...(defender.nearby.length ? { nearby: defender.nearby } : {}),
      models: steps[0]?.matchup.target?.target?.groups.reduce((total, group) => total + group.models, 0) ?? 0,
      rules: [...defenderRules.values()],
    },
    ...whole,
    steps: summaries,
    // The defender's, which the answer is about; an attacker's saved roster on another rules version cites its own documents.
    revisions: publishedRevisions(corpora[0]!.catalogue.revisions),
    attribution: [...new Set(documents.flatMap((document) => document.attribution))],
  }
  return structured(result, {
    attackers: steps.length,
    refused_steps: summaries.filter((step) => step.status === 'refused').length,
    not_calculated: summaries.reduce((total, step) => total + step.attacker.notCalculated.length + step.defender.notCalculated.length, 0),
  })
}

/** `reader` lets a side name the caller's own private roster by id; without it, public and unlisted ones only. */
export function registerFocusFireTools(tools: AgentTools, reader: PrivateRosterReader = NO_PRIVATE_READER) {
  tools.registerTool(
    'simulate_focus_fire',
    {
      title: 'Estimate several units attacking one unit',
      description: `Runs Praetorium's exact combat simulator for up to ${MAX_FOCUS_FIRE_ATTACKERS} attacking units, in order, against one defending unit: each later attacker meets the exact distribution of models lost and wounds on the damaged model the earlier ones leave, never an average. Use it for what it takes to destroy a unit, instead of feeding one simulate_combat result into the next. Each entry of attackers is a simulate_combat attacker side, and the defender a simulate_combat defender side, so a side can be a saved roster's entry; each attacker has its own phase, shooting or melee, modifiers and weaponModes; list every shooting attacker before every melee one, as a turn shoots before it fights. A Command Re-roll or a Stratagem is used once per phase, so give each to one attacker of a phase, and choose a once-per-battle ability on one attacker only. The defender's rules hold against every attacker; a Stratagem the defender uses holds against one attacking unit, so it is refused when several attackers share its phase. Returns, for the whole sequence, the chance the defender is destroyed, expected models destroyed and wounds lost, atLeastModelsDestroyedChance, and modelsDestroyedChance and woundsLostChance, the exact chance of each number of models destroyed and wounds lost; and steps, one per attacker, with its status, sofar (the chance destroyed and expected models and wounds lost once it has attacked), its weapons and weapon modes, the weapon keywords whose effect lies outside the attacks under notModelled, its and the defender's notCalculated rules and its ignoredModifiers, as simulate_combat reports them; a modifier for the phase it does not attack in is listed there too. Rules the simulator cannot calculate are never approximated: a step it cannot calculate is refused with its reasons, the steps before it keep their sofar, the steps after it are not reached, and the whole sequence is refused, so explain the gap rather than retrying with averages. It also refuses a defender whose state it cannot carry from one attacker to the next, such as one whose defences change as it loses wounds. A weapon choice left out of weaponModes takes the option that does most against the defender at its starting strength. One work limit bounds the whole call, its weapon-choice searches included. Errors are reserved for unknown factions, units, rosters or entries, illegal unit sizes, wargear, attachments, enhancements or losses, attackers out of order, excludedWeapons on any side, a Command Re-roll or Stratagem used twice in a phase, a call that takes more work than that limit, and unavailable reference data.`,
      inputSchema: focusFireInputSchema,
      annotations: READ_ONLY_TOOL,
    },
    (input) => simulateFocusFire(input, reader),
  )
}
