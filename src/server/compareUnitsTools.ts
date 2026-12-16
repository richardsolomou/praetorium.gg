import { setImmediate as yieldToEventLoop } from 'node:timers/promises'
import { z } from 'zod'
import { READ_ONLY_TOOL, structured, toolError, type AgentTools } from './agentTools'
import {
  CombatRefusal,
  REFERENCE_UNAVAILABLE,
  builtSimulation,
  byOutcomeRank,
  combatRefused,
  combatant,
  excludedWeapons,
  outcomeRank,
  phaseOutcome,
  rosterCorpora,
  savedRosters,
  simulateCombatInputSchema,
  type Combatant,
  type PhaseOutcome,
} from './combatTools'
import { NO_PRIVATE_READER, type PrivateRosterReader } from './rosterSources'

export const MAX_COMPARED_ATTACKERS = 6
export const MAX_COMPARED_DEFENDERS = 4
/** Each pair is a whole simulate_combat calculation on the shared server, so a call takes a dozen. */
export const MAX_COMPARED_PAIRS = 12

const PHASE_OF_MODE = { combined: 'shootingThenMelee', ranged: 'shooting', melee: 'melee' } as const

const compareUnitsInputSchema = z.object({
  attackers: z
    .array(simulateCombatInputSchema.shape.attacker)
    .min(1)
    .max(MAX_COMPARED_ATTACKERS)
    .describe(
      'The units to compare, each a simulate_combat attacker side, such as a unit of a list and the alternatives to it, or a saved roster entry by roster and entry.',
    ),
  defenders: z
    .array(simulateCombatInputSchema.shape.defender)
    .min(1)
    .max(MAX_COMPARED_DEFENDERS)
    .describe('The targets every attacker is simulated against, each a simulate_combat defender side.'),
  modifiers: simulateCombatInputSchema.shape.modifiers,
  mode: z
    .enum(['combined', 'ranged', 'melee'])
    .default('combined')
    .describe('What to report and rank by: shooting followed by melee (combined), shooting alone (ranged), or melee alone.'),
})
type CompareUnitsInput = z.infer<typeof compareUnitsInputSchema>
type SideInput = CompareUnitsInput['attackers'][number]

const round = (value: number) => Math.round(value * 10_000) / 10_000
const textOf = (error: ReturnType<typeof toolError>) => error.content.map((item) => item.text).join(' ')
const sideName = (side: SideInput) => side.unit ?? `Entry ${side.entry}`

type BuiltSide =
  | { combatant: Combatant; excluded: ReturnType<typeof excludedWeapons>; reasons?: undefined }
  | { reasons: string[]; combatant?: undefined }

/**
 * Every side built once, attackers then defenders, each from the corpus of the rules version its saved roster stands
 * on; a side that cannot be built keeps its reasons, so it is reported once rather than in every pair it is in. Null
 * while reference data is unavailable.
 */
async function comparedSides(input: CompareUnitsInput, reader: PrivateRosterReader) {
  const sides = [...input.attackers, ...input.defenders]
  // Each roster read once however many sides name it; one that can't be read refuses only the sides that name it.
  const sources = [...new Set(sides.flatMap((side) => (side.roster === undefined ? [] : [side.roster])))]
  const reads = new Map(
    await Promise.all(sources.map(async (source) => [source, await savedRosters([{ roster: source }], reader)] as const)),
  )
  const readOf = (side: SideInput) => (side.roster === undefined ? undefined : reads.get(side.roster))
  const rosters = sides.map((side) => {
    const read = readOf(side)
    return read && !read.error ? read.rosters[0] : undefined
  })
  const corpora = await rosterCorpora(rosters)
  if (!corpora) return null
  const settled = await Promise.allSettled(
    sides.map(async (side, at): Promise<BuiltSide> => {
      const attacking = at < input.attackers.length
      const read = readOf(side)
      if (read?.error) return { reasons: [textOf(read.error)] }
      if (!attacking && side.excludedWeapons)
        return { reasons: ["Only the attacker's weapons attack, so leave excludedWeapons off the defender."] }
      const built = await combatant(corpora[at]!, side, attacking ? 'attacker' : 'defender', undefined, rosters[at])
      return { combatant: built, excluded: excludedWeapons(built.snapshot, side.excludedWeapons) }
    }),
  )
  const built = settled.map((side): BuiltSide => {
    if (side.status === 'fulfilled') return side.value
    if (side.reason instanceof CombatRefusal) return { reasons: [...new Set(side.reason.reasons)] }
    throw side.reason
  })
  return { corpora, attackers: built.slice(0, input.attackers.length), defenders: built.slice(input.attackers.length) }
}

const unitNames = (side: Combatant) => side.units.map((unit) => unit.name).join(' + ')

/** Each unit a side fields, without the wargear and citations simulate_combat gives for one pair. */
const compactUnits = (side: Combatant) =>
  side.units.map(({ name, entry, models, startingModels, woundsLost, loadout, enhancement, upgrade }) => ({
    name,
    ...(entry === undefined ? {} : { entry }),
    models,
    ...(startingModels === undefined ? {} : { startingModels }),
    ...(woundsLost === undefined ? {} : { woundsLost }),
    ...(loadout === undefined ? {} : { loadout }),
    ...(enhancement === undefined ? {} : { enhancement }),
    ...(upgrade === undefined ? {} : { upgrade }),
  }))

/** What an attacker does for each 100 points it costs, when the pair has an estimate and the attacker a price. */
function per100(outcome: PhaseOutcome, points: number | undefined) {
  if (!points || outcome.expectedModelsDestroyed === undefined || outcome.expectedWoundsLost === undefined) return {}
  return {
    modelsDestroyedPer100: round((outcome.expectedModelsDestroyed * 100) / points),
    woundsPer100: round((outcome.expectedWoundsLost * 100) / points),
  }
}

/**
 * Every attacker against every defender, each pair calculated as simulate_combat calculates it, grouped by defender and
 * ranked as compare_enhancements ranks its rows. A pair the simulator refuses keeps its reasons in its row, and a side
 * that cannot be built is reported once, so the rest still answer.
 */
export async function compareUnits(input: CompareUnitsInput, reader: PrivateRosterReader = NO_PRIVATE_READER) {
  const pairs = input.attackers.length * input.defenders.length
  if (pairs > MAX_COMPARED_PAIRS)
    return toolError(
      'validation',
      `compare_units answers at most ${MAX_COMPARED_PAIRS} attacker and defender pairs, and this call asks for ${pairs} (${input.attackers.length} attackers by ${input.defenders.length} defenders). Split it into calls of ${MAX_COMPARED_PAIRS} pairs or fewer, such as the same attackers against fewer defenders per call.`,
    )
  const sides = await comparedSides(input, reader)
  if (!sides) return combatRefused([REFERENCE_UNAVAILABLE], 'unavailable')
  const { corpora, attackers, defenders } = sides
  const phase = PHASE_OF_MODE[input.mode]
  let rowCount = 0
  let refusedPairs = 0
  const groups = []
  for (const [d, defender] of defenders.entries()) {
    const defenderInput = input.defenders[d]!
    if (!defender.combatant) {
      groups.push({ defender: d + 1, name: sideName(defenderInput), refused: defender.reasons })
      continue
    }
    const rows = []
    for (const [a, attacker] of attackers.entries()) {
      if (!attacker.combatant) continue
      // Each pair calculates synchronously, so let the server answer other requests between them.
      if (rows.length || d) await yieldToEventLoop()
      const attackerInput = input.attackers[a]!
      const pair = { attacker: attackerInput, defender: defenderInput, modifiers: input.modifiers }
      const result = await builtSimulation(
        [corpora[a]!, corpora[input.attackers.length + d]!],
        [attacker.combatant, defender.combatant],
        attacker.excluded,
        pair,
      )
      const outcome = phaseOutcome(result, phase)
      const notCalculated = [...new Set([...result.attacker.notCalculated, ...result.defender.notCalculated].map((rule) => rule.name))]
      // The warnings simulate_combat gives with every answer, so a row never reads as including a modifier or keyword effect
      // the simulator left out.
      const notModelled = [
        ...new Set(
          (input.mode === 'combined' ? [result.shooting, result.melee] : [result[phase as 'shooting' | 'melee']]).flatMap((part) =>
            'notModelled' in part && part.notModelled ? part.notModelled : [],
          ),
        ),
      ]
      rows.push({
        attacker: a + 1,
        name: unitNames(attacker.combatant),
        units: compactUnits(attacker.combatant),
        ...(attacker.combatant.points === undefined ? {} : { points: attacker.combatant.points }),
        outcome,
        ...per100(outcome, attacker.combatant.points),
        ...(notCalculated.length ? { notCalculated } : {}),
        ...(result.ignoredModifiers ? { ignoredModifiers: result.ignoredModifiers } : {}),
        ...(notModelled.length ? { notModelled } : {}),
        ...(result.attacker.excludedWeapons ? { excludedWeapons: result.attacker.excludedWeapons } : {}),
        simulatorUrl: result.simulatorUrl,
      })
      if (outcome.status === 'refused') refusedPairs++
    }
    rows.sort((left, right) => byOutcomeRank(outcomeRank(left.outcome), outcomeRank(right.outcome)))
    rowCount += rows.length
    groups.push({
      defender: d + 1,
      name: unitNames(defender.combatant),
      ...(defender.combatant.points === undefined ? {} : { points: defender.combatant.points }),
      rows,
    })
  }
  const refusedAttackers = attackers.flatMap((attacker, a) =>
    attacker.reasons ? [{ attacker: a + 1, name: sideName(input.attackers[a]!), refused: attacker.reasons }] : [],
  )
  return structured(
    { mode: input.mode, defenders: groups, ...(refusedAttackers.length ? { refusedAttackers } : {}) },
    {
      pairs: rowCount,
      refused_pairs: refusedPairs,
      refused_sides: refusedAttackers.length + defenders.filter((defender) => defender.reasons).length,
    },
  )
}

/** `reader` lets a side name the caller's own private roster by id; without it, public and unlisted ones only. */
export function registerCompareUnitsTools(tools: AgentTools, reader: PrivateRosterReader = NO_PRIVATE_READER) {
  tools.registerTool(
    'compare_units',
    {
      title: 'Compare several units against several targets',
      description: `Runs Praetorium's exact combat simulator for every pair of up to ${MAX_COMPARED_ATTACKERS} attacking units and up to ${MAX_COMPARED_DEFENDERS} defending units, at most ${MAX_COMPARED_PAIRS} pairs in one call, each calculated as simulate_combat calculates it. Use it to judge which unit does most for its points against the targets that matter, such as a unit of a list against its alternatives, in one call instead of a simulate_combat call per pair. Each entry of attackers is a simulate_combat attacker side and each entry of defenders a simulate_combat defender side, so a side can be a saved roster's entry by roster and entry; modifiers apply to every pair. mode reports and ranks shooting followed by melee (combined), shooting alone (ranged), or melee alone. Returns defenders, one group per defender with its name and points, and its rows, one per attacker, best first: the likelier kill, then more models destroyed, then more wounds. Each row has the attacker's name, units and points (attached units, enhancements and upgrades included, as the list prices them), outcome with its status and expectedModelsDestroyed, expectedWoundsLost and destroyedChance, modelsDestroyedPer100 and woundsPer100 for each 100 points it costs, notCalculated naming the rules either side's result leaves out, ignoredModifiers naming each shared modifier that changes nothing for that pair, so never read it as applied, notModelled naming weapon keyword effects outside the attacks, and the pair's simulator link. Rules the simulator cannot calculate are never approximated: a pair it cannot estimate keeps its row with status refused and its reasons, and the other rows still answer; a side that cannot be built, such as an unknown unit or roster, is reported once, an attacker under refusedAttackers and a defender in its group with refused, and the rest still answer. Explain notCalculated rules and refusals rather than ranking them. The answer leaves out weapons, weapon modes, rule choices and citations: for one pair's full detail, or to change a rule or weapon mode, call simulate_combat with that pair. More than ${MAX_COMPARED_PAIRS} pairs is refused, so split a larger comparison into several calls.`,
      inputSchema: compareUnitsInputSchema,
      annotations: READ_ONLY_TOOL,
    },
    (input) => compareUnits(input, reader),
  )
}
