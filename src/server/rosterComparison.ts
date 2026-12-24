import { setImmediate as yieldToEventLoop } from 'node:timers/promises'
import { z } from 'zod'
import { servedVsDataUnits } from './servedVsData'
import { withVsDataSaves } from '../shared/vsDataSaves'
import { saveRosterSchema } from '../contracts/schemas'
import { combatRuleChoiceSchema } from '../contracts/simulatorState'
import { uniqueBy } from '../core/collections'
import type { CombatResult } from '../core/combat'
import { ignoredAdjustments, type IgnoredAdjustment } from '../core/combatAdjustmentEffects'
import { combatAdjustmentsSchema, type CombatAdjustments } from '../core/combatAdjustments'
import { unquotedLabel } from '../core/combatReading'
import { joinKey } from '../core/text'
import {
  combatEffectAppliesTo,
  combatRuleChoices,
  combatRuleKey,
  combatRuleNotCalculated,
  combatRuleSelections,
  type CombatRule,
  type CombatRuleEffect,
} from '../core/combatRules'
import type { CombatRequest } from '../core/combatMatchup'
import { noExclusions, strongestWeaponPreferences, type CombatantSnapshot } from '../core/combatMatchup'
import {
  bestRosterMatches,
  rosterCombatIndices,
  rosterCombatRequest,
  summarizeRosterCombat,
  type CombatMetric,
  type RosterCombatSummary,
} from '../core/rosterCombatTable'
import { forEachConcurrently } from '../shared/forEachConcurrently'
import { calculateRosterPrice } from '../shared/pricing'
import { combatantSnapshot, unitTotal } from '../shared/combatSnapshots'
import { rosterCombatantSteps } from '../shared/rosterCombatants'
import { variantUnitName } from '../shared/variantNames'
import { READ_ONLY_TOOL, structured, toolError, type AgentTools } from './agentTools'
import { app } from './app'
import { agentPoolWork } from './agentPoolWork'
import { completeStepsCooperatively } from './canonicalCatalogue'
import { combatCalculationPool } from './combatCalculationPool'
import {
  NO_PRIVATE_READER,
  patchedRoster,
  rosterReadFacts,
  rostersOfSources,
  rosterPatchSchema,
  rosterSourceSchema,
  type PrivateRosterReader,
} from './rosterSources'

// The table holds the shared workers simulate_combat uses, so one request may not hold them for long.
const COMPARISON_TIMEOUT_MS = 30_000
// A 3,000-point list fields about 25 units; past that the answer grows beyond what an agent can read.
const MAX_PAIRINGS = 625
// Two pairings at a time, each asking a few calculations, keep a run's share of the pool's 64 pending calculations small.
const LANES = 2
const BATCH = 4
/** How long a table works before the server's other requests take a turn. */
const TABLE_SLICE_MS = 16

const PHASES = { shooting: 'ranged', melee: 'melee', shootingThenMelee: 'combined' } as const
type Phase = keyof typeof PHASES
const MEASURES = {
  expectedModelsDestroyed: 'meanKills',
  expectedWoundsLost: 'meanDamage',
  destroyedChance: 'wipe',
} as const satisfies Record<string, CombatMetric>
type Measure = keyof typeof MEASURES

const SHARES = ['woundsLostShare', 'pointsRemovedShare'] as const
type Rank = Measure | (typeof SHARES)[number]

const phaseNames = Object.keys(PHASES) as [Phase, ...Phase[]]
const measureNames = Object.keys(MEASURES) as [Measure, ...Measure[]]
const rankNames = [...measureNames, ...SHARES] as [Rank, ...Rank[]]

/**
 * A side's rule choices by rule id: a number as simulate_combat takes it, or an option's label, or several labels, as
 * simulate_combat's rules list them, which each unit holding the rule takes the first of it lists. A label settles a rule
 * whose options differ with each unit's keywords, as Cold Fervour reads Active on Destroyers and its condition elsewhere.
 */
const sideRuleChoicesSchema = z
  .record(
    z.string().max(400),
    z.union([combatRuleChoiceSchema, z.string().min(1).max(200), z.array(z.string().min(1).max(200)).min(1).max(10)]),
  )
  .refine((choices) => Object.keys(choices).length <= 60, 'Choose at most 60 rules.')

const inputSchema = z.object({
  attacker: rosterSourceSchema('The attacking roster, in the shape save_roster and check_roster take.'),
  attackerPatch: rosterPatchSchema.optional().describe("Changes to try on the attacking roster, in the shape check_roster's patch takes."),
  attackerRules: sideRuleChoicesSchema
    .optional()
    .describe(
      'Rules and stratagems to switch on for every attacking unit that has them, by rule id from simulate_combat\'s rules for those units: 0 turns a rule off and n selects its nth option, as there. A unit lists only the options its keywords allow, so where units list different options of one rule, n counts them on the unit that lists the most, and each other unit takes that same option when it lists it, or keeps its default; a number two units with as many options read as different options is refused. Name the option instead, by its label in simulate_combat\'s rules, or give several labels, and each unit holding the rule takes the first of them it lists, or keeps its default: ["Active", "Condition the rule states"] switches on a rule whose one option reads differently on different units. chosenRules names the option taken. A custom ability\'s id that several units hold is refused, as each unit\'s is its own.',
    ),
  defender: rosterSourceSchema('The defending roster, in the same shape.'),
  defenderPatch: rosterPatchSchema.optional().describe("Changes to try on the defending roster, in the shape check_roster's patch takes."),
  defenderRules: sideRuleChoicesSchema
    .optional()
    .describe('Rules and stratagems to switch on for every defending unit that has them, in the same shape as attackerRules.'),
  phases: z.array(z.enum(phaseNames)).min(1).max(phaseNames.length).optional().describe('Phases to return; defaults to all three.'),
  measures: z
    .array(z.enum(measureNames))
    .min(1)
    .max(measureNames.length)
    .optional()
    .describe('Numbers each pairing holds, in this order; defaults to all three.'),
  modifiers: combatAdjustmentsSchema
    .optional()
    .describe(
      'Situational modifiers applied to every pairing, in the shape simulate_combat\'s modifiers take, such as { "melee": { "charged": true } } for an army that charges or { "ranged": { "distance": 18 } }. ignoredModifiers lists each one that changes nothing in a pairing, with those pairings, or everyPairing when it changes nothing anywhere.',
    ),
  rankBy: z
    .enum(rankNames)
    .default('expectedWoundsLost')
    .describe(
      "What bestTargetOf and bestAttackerOf rank by. expectedModelsDestroyed, expectedWoundsLost (the default) and destroyedChance rank by that measure as cells hold it. woundsLostShare ranks by expected wounds lost divided by the defender's total wounds, its wounds in defenders, so 10 wounds off a 10-wound unit outranks 12 off a 40-wound one. pointsRemovedShare ranks by the expected points removed divided by the defender's points, its points in defenders, where each model is worth its own unit's points shared evenly among that unit's models and an attached unit's Characters are destroyed after its other models. A defender without wounds or points in defenders counts as nothing done in a ranking by that share.",
    ),
})
type Roster = z.output<typeof saveRosterSchema>
type Input = Omit<z.output<typeof inputSchema>, 'attacker' | 'attackerPatch' | 'defender' | 'defenderPatch'> & {
  attacker: Roster
  defender: Roster
}

type Role = CombatRuleEffect['role']
type RuleChoices = Readonly<Record<string, number>>
/** A side's rule choices as the agent gives them: by number, or by the labels of the options to take. */
type SideRuleChoices = Readonly<Record<string, number | string | readonly string[]>>
/**
 * A unit as the table fields it. `rules` holds every rule it and its attached units bring, each once, and `field`
 * fields it again with its passive rules and `choices` by rule id.
 */
type TableUnit = {
  name: string
  entries: number[]
  models: number
  snapshot: CombatantSnapshot | null
  rules: readonly CombatRule[]
  field?: (choices: RuleChoices) => CombatantSnapshot
  /** The unit's points, and each model's share of them in the order attacks destroy its models; absent when unpriced. */
  points?: number
  modelPoints?: number[]
  error?: string
}

const isCharacter = (sheet: { keywords: readonly string[] }) => sheet.keywords.some((keyword) => keyword.toLowerCase() === 'character')

/**
 * Each model's share of its own unit's points, in the order attacks destroy an attached unit's models: its Characters
 * last, as the matchup allocates attacks to them (`phaseMatchup`); null when any member is unpriced.
 */
function modelPointsOf(
  members: readonly { models: number; selected: { keywords: readonly string[] } }[],
  points: readonly (number | undefined)[],
) {
  if (points.some((value) => value === undefined)) return null
  return members
    .map((member, index) => ({ member, points: points[index]! }))
    .toSorted((left, right) => Number(isCharacter(left.member.selected)) - Number(isCharacter(right.member.selected)))
    .flatMap(({ member, points: total }) => Array.from({ length: member.models }, () => total / member.models))
}

/**
 * Each unit the roster fields with its attached units, as the simulator's whole-roster table fields it at full strength
 * with its passive rules; `unknown` when the loaded army data has no such catalogue and null when there is no army data
 * to read.
 */
async function tableUnits(roster: Roster): Promise<TableUnit[] | 'unknown' | null> {
  const instance = app()
  const [loaded, rules] = await Promise.all([instance.catalogueFor(roster.catalogueId), instance.rulesFor(roster.catalogueId)])
  if (!loaded) return (await instance.factionsFor()) && !(await instance.factionFor(roster.catalogueId)) ? 'unknown' : null
  const units = await servedVsDataUnits(roster.catalogueId)
  const price = calculateRosterPrice({ ...roster, units: roster.picks }, loaded, rules)
  const pointsOf = new Map((price?.units ?? []).map((unit) => [unit.key, unit.points]))
  const pickIndices = rosterCombatIndices(roster.picks)
  const projections = await completeStepsCooperatively(
    rosterCombatantSteps(loaded, rules, {
      catalogueId: roster.catalogueId,
      detachmentIds: roster.detachmentIds,
      picks: roster.picks,
      pickIndices,
      inactivePicks: [],
    }),
  )
  return pickIndices.map((pickIndex, at) => {
    const fielded = projections[at]
    const pick = roster.picks[pickIndex]!
    if (!fielded)
      return {
        // Named as `variantUnitName` reads it, from VS Data and the frozen names, so a unit the catalogue lost is still named.
        name: variantUnitName(loaded, rules, pick.catalogueId ?? roster.catalogueId, pick.entryId),
        entries: [pickIndex + 1],
        models: 0,
        snapshot: null,
        rules: [],
        error: 'This unit is missing from the current army data.',
      }
    const projection = withVsDataSaves(fielded, units)
    const members = [projection, ...projection.companions]
    const unit = {
      name: members.map((member) => member.selected.name).join(' + '),
      entries: [pickIndex + 1, ...projection.companions.map((member) => member.pickIndex + 1)],
      models: members.reduce((total, member) => total + member.models, 0),
    }
    const memberRules = members.flatMap((member) => member.rules)
    const field = (choices: RuleChoices) => ({
      ...combatantSnapshot(projection, combatRuleSelections(memberRules, choices)),
      allocationRequired: projection.attachmentErrors.length > 0,
    })
    const memberPoints = [pickIndex, ...projection.companions.map((member) => member.pickIndex)].map((index) => pointsOf.get(index))
    const modelPoints = modelPointsOf(members, memberPoints)
    const priced = modelPoints ? { points: memberPoints.reduce((total: number, value) => total + value!, 0), modelPoints } : {}
    const error = projection.attachmentErrors.map((problem) => `${problem.entryName} ${problem.message}.`).join(' ')
    return { ...unit, snapshot: field({}), rules: uniqueBy(memberRules, combatRuleKey), field, ...priced, ...(error ? { error } : {}) }
  })
}

/**
 * The side's units with `chosen` rules switched on wherever they hold them, and which units each rule reached, so an
 * agent never reads a rule as applied where it was not: `units` where the choice took effect, `notCalculated` where the
 * simulator recognises the rule but cannot apply it, and `noEffect` where the unit holds it but the choice changes
 * nothing for this side, such as a defensive Stratagem on an attacking unit, an option for units of other keywords or a
 * rule its profile already counts. A rule no unit holds is `notOffered`. A choice past a rule's last option is refused,
 * since it would otherwise switch nothing on unnoticed, and so is a number two units with as many options read as
 * different options, which no one numbering settles, and a label no unit lists. The choice replaces the default of each
 * holder that lists it, as on a unit that starts in one state, so such a unit never keeps an option the side did not
 * choose; a holder without that option keeps the default it fields, such as a Detachment rule that is simply active.
 */
function withChosenRules(units: readonly TableUnit[], chosen: SideRuleChoices, role: Role) {
  const choices = units.map((): Record<string, number> => ({}))
  const refusals: string[] = []
  const reach = Object.entries(chosen).map(([id, choice]) => {
    const holders = units.flatMap((unit, index) =>
      unit.rules.filter((rule) => rule.id === id).map((rule) => ({ index, rule, options: rule.included ? [] : combatRuleChoices(rule) })),
    )
    if (!holders.length) return { id, choice, units: [], notOffered: true as const }
    // A custom ability is its own unit's (`customAbilityRules`): a duplicated squad's copy, or another squad's ability of
    // the same datasheet, holds the same id, and one choice can't say which the agent means.
    const owners = [...new Set(holders.flatMap(({ index, rule }) => (rule.customAbility ? [index] : [])))]
    if (owners.length > 1) {
      refusals.push(
        `${holders[0]!.rule.name} (${id}) is a custom ability ${owners.map((index) => `${units[index]!.name} (entry ${units[index]!.entries[0]})`).join(' and ')} each hold as their own; compare those units one at a time, each with simulate_combat, to choose it.`,
      )
      return { id, choice, units: [] }
    }
    // A unit's keywords leave out the options meant for others (`forUnit`), so one number can name another option on
    // another unit: the choice is the option the unit with the most options numbers so, found on each by its label.
    const widest = holders.reduce((most, holder) => (holder.options.length > most.options.length ? holder : most))
    const number = typeof choice === 'number' ? choice : null
    const labels = typeof choice === 'number' ? [] : typeof choice === 'string' ? [choice] : choice
    const named = number === null ? chosenOptions(holders, labels) : null
    const picked = number === null ? undefined : widest.options[number - 1]
    if (number !== null && number > widest.options.length && widest.options.length)
      refusals.push(
        `${widest.rule.name} (${id}) has ${widest.options.length} options; choose 0 to turn it off or 1 to ${widest.options.length}.`,
      )
    const rival =
      picked && holders.find(({ options }) => options.length === widest.options.length && options[number! - 1]!.label !== picked.label)
    if (rival)
      refusals.push(
        `${widest.rule.name} (${id}) lists different options on ${units[widest.index]!.name} and ${units[rival.index]!.name}, so choice ${number} names a different option on each; name the option, as its label in simulate_combat's rules, instead.`,
      )
    for (const { index, label } of named?.ambiguous ?? [])
      refusals.push(
        `${widest.rule.name} (${id}) has more than one option reading ${label} on ${units[index]!.name}; compare that unit with simulate_combat instead.`,
      )
    if (named && !named.taken.size && widest.options.length)
      refusals.push(
        `${widest.rule.name} (${id}) has no option named ${labels.join(' or ')}; its units list ${uniqueBy(
          holders.flatMap(({ rule, options }) => options.map((option) => unquotedLabel(option.label, rule.description))),
          joinKey,
        ).join(', ')}.`,
      )
    const reached = new Set<number>()
    const notCalculated = new Set<number>()
    const noEffect = new Set<number>()
    for (const { index, rule, options } of holders) {
      const at = named ? (named.taken.get(index) ?? 0) : picked ? options.findIndex((option) => option.label === picked.label) + 1 : 0
      const off = !named && !picked
      const acts =
        options.length &&
        (off || (at > 0 && options[at - 1]!.effects.some((effect) => effect.activates?.length || combatEffectAppliesTo(effect, role))))
      if (options.length && (off || at > 0)) choices[index]![id] = at
      if (acts) reached.add(index)
      else if (!options.length && combatRuleNotCalculated(rule, [role])) notCalculated.add(index)
      else noEffect.add(index)
    }
    const takenLabels = named
      ? uniqueBy(
          holders.flatMap(({ index, rule, options }) => {
            const at = named.taken.get(index)
            return at ? [unquotedLabel(options[at - 1]!.label, rule.description)] : []
          }),
          joinKey,
        )
      : []
    return {
      id,
      name: widest.rule.name,
      choice,
      ...(widest.options.length
        ? { option: named ? takenLabels.join(', ') : picked ? unquotedLabel(picked.label, widest.rule.description) : 'Off' }
        : {}),
      units: [...reached],
      ...(notCalculated.size ? { notCalculated: [...notCalculated] } : {}),
      ...(noEffect.size ? { noEffect: [...noEffect].filter((index) => !reached.has(index)) } : {}),
    }
  })
  return {
    units: units.map((unit, index) =>
      unit.field && Object.keys(choices[index]!).length ? { ...unit, snapshot: unit.field(choices[index]!) } : unit,
    ),
    reach,
    refusals,
  }
}

/**
 * The option each holder takes of the labels an agent names, the first of them it lists: by its own label, or as
 * simulate_combat prints it (`unquotedLabel`), by holder; and each holder on which a label reads as several options.
 */
function chosenOptions(
  holders: readonly { index: number; rule: TableUnit['rules'][number]; options: ReturnType<typeof combatRuleChoices> }[],
  labels: readonly string[],
) {
  const taken = new Map<number, number>()
  const ambiguous: { index: number; label: string }[] = []
  for (const { index, rule, options } of holders)
    for (const label of labels) {
      const key = joinKey(label)
      const own = options.flatMap((option, at) => (joinKey(option.label) === key ? [at + 1] : []))
      const printed = options.flatMap((option, at) => (joinKey(unquotedLabel(option.label, rule.description)) === key ? [at + 1] : []))
      const found = own.length ? own : printed
      if (found.length > 1) ambiguous.push({ index, label })
      if (found.length === 1) taken.set(index, found[0]!)
      if (found.length) break
    }
  return { taken, ambiguous }
}

const BUSY = 'The calculation service is busy.'

/**
 * A pairing's summary, each phase's chances of each number of models destroyed, which a points share reads, and the
 * modifiers that changed nothing in it.
 */
type Pairing = { summary: RosterCombatSummary; kills: Partial<Record<keyof RosterCombatSummary, number[]>>; ignored: IgnoredAdjustment[] }
const SUMMARY_PHASES = ['ranged', 'melee', 'combined'] as const

/** Every pairing of the two sides' units under `adjustments` it could finish before `signal` aborts, keyed by `row:column`. */
async function calculateTable(attackers: TableUnit[], defenders: TableUnit[], adjustments: CombatAdjustments, signal: AbortSignal) {
  const stop = new AbortController()
  const abort = () => stop.abort(signal.reason)
  signal.addEventListener('abort', abort, { once: true })
  let slice = performance.now()
  // Choosing a pairing's weapons runs on the server's one thread, and answers the pool already holds never leave it.
  const letOthersIn = async () => {
    if (performance.now() - slice < TABLE_SLICE_MS) return
    await yieldToEventLoop()
    slice = performance.now()
  }
  const calculate = async (requests: CombatRequest[]) => {
    await letOthersIn()
    const answers = []
    for (let start = 0; start < requests.length; start += BATCH)
      answers.push(
        ...(await Promise.all(
          requests.slice(start, start + BATCH).map((request) => combatCalculationPool.calculate(request, stop.signal)),
        )),
      )
    return answers
  }
  // Repeated units, such as two identical squads, share one calculation per opponent.
  const identities = new Map<string, number>()
  const identity = (unit: TableUnit) => {
    const key = JSON.stringify([unit.snapshot, unit.error])
    if (!identities.has(key)) identities.set(key, identities.size)
    return identities.get(key)!
  }
  const rows = attackers.map(identity)
  const columns = defenders.map(identity)
  const pairings = new Map<string, Promise<Pairing>>()
  const results = new Map<string, Pairing>()
  let stoppedBy: string | undefined
  const cells = [...attackers.keys()].flatMap((row) => [...defenders.keys()].map((column) => [row, column] as const))
  try {
    await forEachConcurrently(
      cells,
      LANES,
      async ([row, column]) => {
        const attacker = attackers[row]!
        const defender = defenders[column]!
        const key = `${rows[row]}:${columns[column]}`
        const pairing =
          pairings.get(key) ??
          (async () => {
            await letOthersIn()
            const preferences = await strongestWeaponPreferences(
              attacker.snapshot,
              defender.snapshot,
              { preferences: {}, excluded: noExclusions(), allocation: [] },
              adjustments,
              calculate,
            )
            const { request, unavailable, matchup } = rosterCombatRequest(
              attacker.snapshot,
              defender.snapshot,
              attacker.error ?? defender.error,
              preferences,
              adjustments,
            )
            const answer = await combatCalculationPool.calculate(request, stop.signal)
            return {
              summary: summarizeRosterCombat(answer, unavailable),
              kills: Object.fromEntries(
                SUMMARY_PHASES.flatMap((phase) => {
                  const result = answer[phase]?.result
                  return result ? [[phase, result.kills]] : []
                }),
              ),
              ignored: Object.keys(adjustments).length ? ignoredAdjustments(adjustments, matchup.scenario) : [],
            }
          })()
        pairings.set(key, pairing)
        try {
          results.set(`${row}:${column}`, await pairing)
        } catch (error) {
          if (stop.signal.aborted) return
          const message = error instanceof Error ? error.message : String(error)
          // Someone else holds the shared workers, so the rest of the table waits for another request.
          if (message === BUSY) {
            stoppedBy = 'The simulator was busy, so the table stopped early.'
            stop.abort(error)
            return
          }
          const failed = { error: message }
          results.set(`${row}:${column}`, { summary: { ranged: failed, melee: failed, combined: failed }, kills: {}, ignored: [] })
        }
      },
      stop.signal,
    )
  } finally {
    signal.removeEventListener('abort', abort)
  }
  return { results, stoppedBy: stoppedBy ?? (signal.aborted ? 'The table reached its time limit.' : undefined) }
}

/**
 * A calculated pairing's number for `rank`: a measure as cells hold it, or the share of the defender it removes, which is
 * undefined where the defender's wounds or points are unknown.
 */
function rankScore(
  rank: Rank,
  result: Pick<CombatResult, CombatMetric>,
  kills: number[] | undefined,
  defender: TableUnit,
  wounds: number | null,
) {
  if (rank === 'woundsLostShare') return wounds ? result.meanDamage / wounds : undefined
  if (rank === 'pointsRemovedShare') {
    if (!kills || !defender.points || !defender.modelPoints) return undefined
    // removed[n] is the points of the first n models destroyed.
    const removed = [0]
    for (const points of defender.modelPoints) removed.push(removed.at(-1)! + points)
    return kills.reduce((total, chance, killed) => total + chance * removed[Math.min(killed, removed.length - 1)]!, 0) / defender.points
  }
  return result[MEASURES[rank]]
}

const rounded = (measure: Measure, value: number) => {
  const places = measure === 'destroyedChance' ? 1_000 : 100
  return Math.round(value * places) / places
}

export async function compareRosters(input: Input, signal: AbortSignal) {
  for (const [side, roster] of [
    ['attacking', input.attacker],
    ['defending', input.defender],
  ] as const) {
    try {
      rosterCombatIndices(roster.picks)
    } catch (error) {
      return toolError('refused', `The ${side} roster cannot be compared: ${(error as Error).message}`)
    }
  }
  const [passiveAttackers, passiveDefenders] = await Promise.all([tableUnits(input.attacker), tableUnits(input.defender)])
  for (const [side, units, roster] of [
    ['attacking', passiveAttackers, input.attacker],
    ['defending', passiveDefenders, input.defender],
  ] as const) {
    if (units === 'unknown')
      return toolError(
        'validation',
        `No army uses the ${side} roster's catalogueId ${roster.catalogueId}. Take it from import_roster, get_my_roster or list_units.`,
      )
  }
  if (!passiveAttackers || !passiveDefenders || passiveAttackers === 'unknown' || passiveDefenders === 'unknown')
    return toolError('unavailable', 'Praetorium army data is temporarily unavailable.')
  if (!passiveAttackers.length || !passiveDefenders.length) return toolError('refused', 'Both rosters need at least one unit.')
  const attackerReach = input.attackerRules && withChosenRules(passiveAttackers, input.attackerRules, 'attacker')
  const defenderReach = input.defenderRules && withChosenRules(passiveDefenders, input.defenderRules, 'defender')
  const refusals = [
    ...(attackerReach?.refusals ?? []).map((refusal) => `attackerRules: ${refusal}`),
    ...(defenderReach?.refusals ?? []).map((refusal) => `defenderRules: ${refusal}`),
  ]
  if (refusals.length) return toolError('validation', refusals.join(' '))
  const attackers = attackerReach?.units ?? passiveAttackers
  const defenders = defenderReach?.units ?? passiveDefenders
  const total = attackers.length * defenders.length
  if (total > MAX_PAIRINGS)
    return toolError(
      'refused',
      `These rosters make ${total} pairings; compare at most ${MAX_PAIRINGS}. Pass a smaller roster, such as part of a list.`,
    )
  const adjustments = input.modifiers ?? {}
  const { results, stoppedBy } = await calculateTable(attackers, defenders, adjustments, signal)
  const wounds = (units: readonly TableUnit[]) => units.map(({ snapshot }) => snapshot && unitTotal(snapshot, 'wounds'))
  const [attackerWounds, defenderWounds] = [wounds(attackers), wounds(defenders)]
  const phases = input.phases ?? phaseNames
  const measures = input.measures ?? measureNames
  const notCalculated = new Map<string, { phase: Phase; reason: string; pairings: [number, number][] }>()
  const table = (phase: Phase) => {
    const key = PHASES[phase]
    const cell = (row: number, column: number) => results.get(`${row}:${column}`)?.summary[key]
    // A pairing's rank score, an error where it was not calculated, or undefined while it is unfinished.
    const scored = (row: number, column: number) => {
      const answer = cell(row, column)
      if (!answer) return undefined
      if (!answer.result) return { error: answer.error }
      const score = rankScore(
        input.rankBy,
        answer.result,
        results.get(`${row}:${column}`)!.kills[key],
        defenders[column]!,
        defenderWounds[column] ?? null,
      )
      // A share without the defender's wounds or points counts as nothing done.
      return { result: { score: score ?? 0 } }
    }
    const rows = [...attackers.keys()]
    const columns = [...defenders.keys()]
    const cells = rows.map((row) =>
      columns.map((column) => {
        const answer = cell(row, column)
        const reason = !answer ? 'Not finished before the table stopped.' : answer.result ? null : (answer.error ?? 'Not calculated.')
        if (reason === null) return measures.map((measure) => rounded(measure, answer!.result![MEASURES[measure]]))
        const group = notCalculated.get(`${phase}\n${reason}`) ?? { phase, reason, pairings: [] }
        group.pairings.push([row, column])
        notCalculated.set(`${phase}\n${reason}`, group)
        return null
      }),
    )
    return {
      cells,
      bestTargetOf: rows.map((row) =>
        bestRosterMatches(
          columns.map((column) => scored(row, column)),
          'score',
        ),
      ),
      bestAttackerOf: columns.map((column) =>
        bestRosterMatches(
          rows.map((row) => scored(row, column)),
          'score',
        ),
      ),
    }
  }
  // A modifier that changes nothing is named once with the pairings it changes nothing in, not once per cell.
  const ignored = new Map<string, IgnoredAdjustment & { pairings: [number, number][] }>()
  for (const [cellKey, { ignored: unchanged }] of results) {
    const [row, column] = cellKey.split(':').map(Number) as [number, number]
    for (const modifier of unchanged) {
      const key = JSON.stringify([modifier.modifier, modifier.value, modifier.reason])
      const group = ignored.get(key) ?? { ...modifier, pairings: [] }
      group.pairings.push([row, column])
      ignored.set(key, group)
    }
  }
  const unit =
    (side: readonly (number | null)[]) =>
    ({ name, entries, models, snapshot, points }: TableUnit, index: number) => ({
      name,
      entries,
      models,
      ...(snapshot ? { wounds: side[index] } : {}),
      ...(points !== undefined ? { points } : {}),
    })
  return structured({
    status: results.size === total ? 'complete' : 'partial',
    ...(stoppedBy && results.size < total ? { stoppedBy } : {}),
    pairings: total,
    calculated: results.size,
    attackers: attackers.map(unit(attackerWounds)),
    defenders: defenders.map(unit(defenderWounds)),
    measures,
    rankBy: input.rankBy,
    ...(attackerReach || defenderReach
      ? {
          chosenRules: {
            ...(attackerReach ? { attacker: attackerReach.reach } : {}),
            ...(defenderReach ? { defender: defenderReach.reach } : {}),
          },
        }
      : {}),
    ...Object.fromEntries(phases.map((phase) => [phase, table(phase)])),
    notCalculated: [...notCalculated.values()],
    ...(input.modifiers
      ? {
          ignoredModifiers: [...ignored.values()].map(({ pairings, ...modifier }) =>
            pairings.length === total ? { ...modifier, everyPairing: true } : { ...modifier, pairings },
          ),
        }
      : {}),
  })
}

/** A side's refusal, saying which side it is, so the agent knows which roster or patch to fix. */
const refusedSide = (side: string, refusal: ReturnType<typeof toolError>) => ({
  ...refusal,
  content: refusal.content.map((item) => ({ ...item, text: `${side} roster: ${item.text}` })),
})

export function registerRosterComparisonTools(tools: AgentTools, reader: PrivateRosterReader = NO_PRIVATE_READER) {
  tools.registerTool(
    'compare_rosters',
    {
      title: 'Compare two rosters in combat',
      description:
        "Runs every unit of one roster, with its attached units, against every unit of another in Praetorium's exact combat simulator, as the simulator's whole-roster table does: one call instead of a simulate_combat call per pairing. attackers and defenders list the units in roster order, entries giving their 1-based roster entries as check_roster numbers them, with their total wounds and, where the list prices them, points. Each phase's cells[attacker][defender] holds the measures in the order measures names, or null when that pairing could not be calculated; notCalculated groups those by phase and reason. bestTargetOf[attacker] lists the defenders that attacker does most to, and bestAttackerOf[defender] the attackers that do most to that defender, by rankBy; each is judged alone, ignores pairings it could not calculate, and is empty while any pairing in its row or column is unfinished or nothing does damage. Units start at full strength: passive rules apply, while stratagems and conditional rules stay off unless attackerRules or defenderRules choose them, conditions such as cover, range or a charge stay off unless modifiers set them, and each weapon choice takes the option that does most against that target. modifiers apply to every pairing, as simulate_combat's do, and ignoredModifiers names each that changes nothing, with the pairings it changes nothing in, or everyPairing; never read one as applied there. attackerRules and defenderRules switch on rules and stratagems for a whole side, by the rule ids and choice numbers simulate_combat's rules list for a unit of that side, such as a Detachment rule at one option: each applies to every unit of that side holding it, and where its units list different options, the number counts them on the unit that lists the most, or a choice names the options by label, each unit taking the first it lists. chosenRules then lists, per side and in the order chosen, the option taken, the units (indices into attackers or defenders) each rule reached; notCalculated the units holding a rule the simulator cannot calculate, so their cells leave it out; noEffect the units holding it where that choice changes nothing for their side; and notOffered a rule no unit holds. Never read a rule as applied to a unit chosenRules does not list under units. Each cell is judged alone, so a stratagem or Command Re-roll used once per phase is counted in every cell, which overstates what one phase allows: read it as what one unit gains from it. A partial status means the table stopped early, as stoppedBy says; its finished pairings stand. Two 2,000-point lists take a second or two, and the table stops after 30 seconds. Drill into one pairing with simulate_combat for losses, weapon modes or a rule only one unit gets. Either side takes a saved roster's id or link instead of the roster, with its own patch; updatedAt.attacker and updatedAt.defender give a saved side's version, which its patch's baseUpdatedAt names, and patched.attacker and patched.defender name each entry a side's patch removed or replaced.",
      inputSchema,
      annotations: READ_ONLY_TOOL,
    },
    async ({ attacker, attackerPatch, defender, defenderPatch, ...input }) => {
      const [attackerRead, defenderRead] = await rostersOfSources([attacker, defender], reader)
      const attacking = patchedRoster(attackerRead!, attackerPatch)
      const defending = patchedRoster(defenderRead!, defenderPatch)
      if ('refusal' in attacking) return refusedSide('Attacking', attacking.refusal)
      if ('refusal' in defending) return refusedSide('Defending', defending.refusal)
      const rosters = { ...input, attacker: attacking.roster, defender: defending.roster }
      const compared = await agentPoolWork(() => compareRosters(rosters, AbortSignal.timeout(COMPARISON_TIMEOUT_MS)))
      if (!compared) return toolError('unavailable', 'The simulator is busy with other roster comparisons just now. Try again shortly.')
      if ('isError' in compared) return compared
      // Each saved side's version, a patch's baseUpdatedAt, and the entries its patch removed or replaced, as check_roster gives them.
      const [attackerFacts, defenderFacts] = await Promise.all([rosterReadFacts(attacking), rosterReadFacts(defending)])
      const bySide = <T>(attackerValue: T | undefined, defenderValue: T | undefined) =>
        attackerValue === undefined && defenderValue === undefined
          ? undefined
          : {
              ...(attackerValue === undefined ? {} : { attacker: attackerValue }),
              ...(defenderValue === undefined ? {} : { defender: defenderValue }),
            }
      const updatedAt = bySide(attackerFacts.updatedAt, defenderFacts.updatedAt)
      const patched = bySide(attackerFacts.patched, defenderFacts.patched)
      return updatedAt || patched
        ? structured({ ...compared.structuredContent, ...(updatedAt ? { updatedAt } : {}), ...(patched ? { patched } : {}) })
        : compared
    },
  )
}
