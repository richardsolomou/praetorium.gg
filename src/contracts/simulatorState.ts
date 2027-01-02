import { z } from 'zod'
import { fromBase64Url, toBase64Url } from '../core/base64'
import { COMBAT_PHASES, MAX_FOCUS_FIRE_ATTACKERS } from '../core/combat'
import { combatAdjustmentsSchema } from '../core/combatAdjustments'
import { rosterPickSchema } from '../core/pickSchemas'
import { idSchema } from '../core/idSchemas'
import { picksWithoutPlan } from '../core/startingPlan'

const key = z.string().max(400)
const weaponPreferencesSchema = z.record(key, z.string().max(200))
const phaseWeapons = z.array(z.string().max(200)).max(60)

export const matchupSettingsSchema = z.object({
  adjustments: combatAdjustmentsSchema,
  preferences: weaponPreferencesSchema,
  excluded: z.object({ ranged: phaseWeapons, melee: phaseWeapons }),
  allocation: z.array(z.string().max(200)).max(20),
})
export type MatchupSettings = z.infer<typeof matchupSettingsSchema>

const savedRosterSource = z.object({ id: idSchema })
const sealedEventRosterSource = z.object({ sealedEvent: z.object({ token: idSchema, eventToken: idSchema, userId: idSchema }) })
/** Anyone who may watch the battle may read this, however its saved roster is shared. */
const battleRosterSource = z.object({ battle: z.object({ token: idSchema, playerId: idSchema }) })
export const simulatorRosterSourceSchema = z.union([savedRosterSource, sealedEventRosterSource, battleRosterSource])
export type SimulatorRosterSource = z.infer<typeof simulatorRosterSourceSchema>
const pickIndexSchema = z.int().min(0).max(500)
/**
 * 0 is off, and a rule whose options a player picks several of numbers every combination of them,
 * so up to ten options take 1023.
 */
export const combatRuleChoiceSchema = z.int().min(0).max(1023)
/** By rule id, as simulate_combat takes them for one unit and compare_rosters for a whole side. */
export const combatRuleChoicesSchema = z
  .record(key, combatRuleChoiceSchema)
  .refine((choices) => Object.keys(choices).length <= 60, 'Choose at most 60 rules.')

const sideSchema = z.object({
  catalogueId: idSchema,
  pick: rosterPickSchema.omit({ attachedTo: true }),
  rules: z.record(key, combatRuleChoiceSchema),
  preferences: weaponPreferencesSchema.optional(),
  /**
   * `attachedTo` joins an earlier unit in `[pick, ...attached]`, as a Loyal Protector joins a
   * Command Squad.
   */
  attached: z
    .array(rosterPickSchema.omit({ attachedTo: true }).extend({ attachedTo: z.int().min(1).max(6).optional() }))
    .max(7)
    .refine((units) => units.every((unit, at) => (unit.attachedTo ?? 0) <= at), 'An attached unit joins the main unit or an earlier one.')
    .optional(),
  /** For a side fielded without a roster, as an assistant's matchup names them. */
  detachmentIds: z.array(idSchema).max(4).optional(),
  roster: z
    .preprocess(
      // Links shared before sealed events had their name spell the source `league`.
      (value) =>
        value && typeof value === 'object' && 'league' in value
          ? (({ league, ...rest }) => ({ ...rest, sealedEvent: league }))(value)
          : value,
      z.union([
        savedRosterSource.extend({ pickIndex: pickIndexSchema }),
        sealedEventRosterSource.extend({ pickIndex: pickIndexSchema }),
        battleRosterSource.extend({ pickIndex: pickIndexSchema }),
      ]),
    )
    .optional(),
})
export type SimulatorSide = z.infer<typeof sideSchema>

export function rosterSourceKey(source: SimulatorRosterSource) {
  if ('id' in source) return source.id
  if ('battle' in source) return JSON.stringify(['battle', source.battle.token, source.battle.playerId])
  return JSON.stringify(['sealed-event', source.sealedEvent.token, source.sealedEvent.eventToken, source.sealedEvent.userId])
}

/** Lets any roster a picker lists be loaded from its key alone. */
export function rosterSourceFromKey(sourceKey: string): SimulatorRosterSource {
  if (!sourceKey.startsWith('[')) return { id: sourceKey }
  const [kind, ...parts] = JSON.parse(sourceKey) as string[]
  if (kind === 'battle') return { battle: { token: parts[0]!, playerId: parts[1]! } }
  return { sealedEvent: { token: parts[0]!, eventToken: parts[1]!, userId: parts[2]! } }
}

const otherAttackersSchema = z
  .array(z.object({ side: sideSchema, phases: z.enum(['both', ...COMBAT_PHASES]) }))
  .max(MAX_FOCUS_FIRE_ATTACKERS - 1)
export type AttackerPhases = z.infer<typeof otherAttackersSchema>[number]['phases']

/** The first side attacks unless swapped. */
const simulatorStateSchema = z.object({
  v: z.literal(1),
  sides: z.tuple([sideSchema.nullable(), sideSchema.nullable()]),
  swapped: z.boolean(),
  matchup: matchupSettingsSchema.optional(),
  others: otherAttackersSchema.optional(),
})
export type SimulatorState = z.infer<typeof simulatorStateSchema>

const MAX_LENGTH = 8_000
/** A link too long to open is never written into an address or kept. */
export const simulatorLinkFits = (shared: string) => shared.length <= MAX_LENGTH

const withoutPlan = (side: SimulatorSide): SimulatorSide => ({
  ...side,
  pick: picksWithoutPlan([side.pick])[0]!,
  ...(side.attached ? { attached: picksWithoutPlan(side.attached) } : {}),
})

/** Anyone holding the link can read it, so it never says where a unit starts, which a saved roster keeps to its owner. */
export function encodeSimulatorState(state: SimulatorState) {
  const [first, second] = state.sides
  const shared: SimulatorState = {
    ...state,
    sides: [first && withoutPlan(first), second && withoutPlan(second)],
    ...(state.others ? { others: state.others.map((other) => ({ ...other, side: withoutPlan(other.side) })) } : {}),
  }
  return toBase64Url(new TextEncoder().encode(JSON.stringify(shared)))
}

/**
 * A link that does not decode to a valid matchup opens an empty simulator rather than a broken one.
 */
export function decodeSimulatorState(value: string | undefined): SimulatorState | null {
  if (!value || !simulatorLinkFits(value)) return null
  try {
    const parsed = simulatorStateSchema.safeParse(JSON.parse(new TextDecoder().decode(fromBase64Url(value))))
    return parsed.success ? parsed.data : null
  } catch {
    return null
  }
}

/** Ignores attached units and settings; null until both sides are chosen. */
export function simulatorPairing(shared: string) {
  const state = decodeSimulatorState(shared)
  if (!state?.sides.every(Boolean)) return null
  return JSON.stringify([
    state.swapped,
    state.sides.map((side) => [side!.catalogueId, side!.pick.entryId, ...(side!.roster ? [rosterSourceKey(side!.roster)] : [])]),
  ])
}

export function rosterMatchup(catalogueId: string, pick: SimulatorSide['pick'], source: SimulatorRosterSource, pickIndex: number) {
  return encodeSimulatorState({ v: 1, sides: [null, { catalogueId, pick, rules: {}, roster: { ...source, pickIndex } }], swapped: false })
}

export function datasheetMatchup(catalogueId: string, entryId: string, side: 'attacker' | 'defender') {
  const unit = { catalogueId, pick: { entryId, catalogueId }, rules: {} }
  return encodeSimulatorState({ v: 1, sides: side === 'attacker' ? [unit, null] : [null, unit], swapped: false })
}
