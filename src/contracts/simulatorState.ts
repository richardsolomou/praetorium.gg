import { z } from 'zod'
import { fromBase64Url, toBase64Url } from '../core/base64'
import { COMBAT_PHASES, MAX_FOCUS_FIRE_ATTACKERS } from '../core/combat'
import { combatAdjustmentsSchema } from '../core/combatAdjustments'
import { idSchema, rosterPickSchema } from '../core/commands'

const key = z.string().max(400)
const weaponPreferencesSchema = z.record(key, z.string().max(200))
const phaseWeapons = z.array(z.string().max(200)).max(60)

/** The matchup's own choices: modifiers, weapon modes, excluded weapons, and allocation order. */
export const matchupSettingsSchema = z.object({
  adjustments: combatAdjustmentsSchema,
  preferences: weaponPreferencesSchema,
  excluded: z.object({ ranged: phaseWeapons, melee: phaseWeapons }),
  allocation: z.array(z.string().max(200)).max(20),
})
export type MatchupSettings = z.infer<typeof matchupSettingsSchema>

const savedRosterSource = z.object({ id: idSchema })
const sealedEventRosterSource = z.object({ sealedEvent: z.object({ token: idSchema, eventToken: idSchema, userId: idSchema }) })
/** A player's list as a battle froze it, which anyone who may watch the battle may read, however its saved roster is shared. */
const battleRosterSource = z.object({ battle: z.object({ token: idSchema, playerId: idSchema }) })
export const simulatorRosterSourceSchema = z.union([savedRosterSource, sealedEventRosterSource, battleRosterSource])
export type SimulatorRosterSource = z.infer<typeof simulatorRosterSourceSchema>
const pickIndexSchema = z.int().min(0).max(500)
/**
 * A rule's choice, 0 for off, as `combatRuleChoices` numbers it from 1. A rule whose options a player picks several of
 * numbers every combination of them, so up to ten options take 1023.
 */
export const combatRuleChoiceSchema = z.int().min(0).max(1023)
/** Rule choices by rule id, as simulate_combat takes them for one unit and compare_rosters for a whole side. */
export const combatRuleChoicesSchema = z
  .record(key, combatRuleChoiceSchema)
  .refine((choices) => Object.keys(choices).length <= 60, 'Choose at most 60 rules.')

const sideSchema = z.object({
  catalogueId: idSchema,
  pick: rosterPickSchema.omit({ attachedTo: true }),
  rules: z.record(key, combatRuleChoiceSchema),
  preferences: weaponPreferencesSchema.optional(),
  /** Units joined to the main unit, or with `attachedTo` to an earlier one in `[pick, ...attached]`, as a Loyal Protector joins a Command Squad. */
  attached: z
    .array(rosterPickSchema.omit({ attachedTo: true }).extend({ attachedTo: z.int().min(1).max(6).optional() }))
    .max(7)
    .refine((units) => units.every((unit, at) => (unit.attachedTo ?? 0) <= at), 'An attached unit joins the main unit or an earlier one.')
    .optional(),
  /** Detachments whose rules and stratagems the side fields without a roster, as an assistant's matchup names them. */
  detachmentIds: z.array(idSchema).max(4).optional(),
  /** A unit from a saved roster or a revealed sealed event list, simulated with its detachment, enhancements, and attachments. */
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

/** Identifies a side's roster, whichever kind it is. */
export function rosterSourceKey(source: SimulatorRosterSource) {
  if ('id' in source) return source.id
  if ('battle' in source) return JSON.stringify(['battle', source.battle.token, source.battle.playerId])
  return JSON.stringify(['sealed-event', source.sealedEvent.token, source.sealedEvent.eventToken, source.sealedEvent.userId])
}

/** The source a `rosterSourceKey` names, so any roster a picker lists can be loaded from its key alone. */
export function rosterSourceFromKey(sourceKey: string): SimulatorRosterSource {
  if (!sourceKey.startsWith('[')) return { id: sourceKey }
  const [kind, ...parts] = JSON.parse(sourceKey) as string[]
  if (kind === 'battle') return { battle: { token: parts[0]!, playerId: parts[1]! } }
  return { sealedEvent: { token: parts[0]!, eventToken: parts[1]!, userId: parts[2]! } }
}

/** Units attacking the same target after the attacking side, each shooting, fighting or both. */
const otherAttackersSchema = z
  .array(z.object({ side: sideSchema, phases: z.enum(['both', ...COMBAT_PHASES]) }))
  .max(MAX_FOCUS_FIRE_ATTACKERS - 1)
export type AttackerPhases = z.infer<typeof otherAttackersSchema>[number]['phases']

/** Everything a shared simulator link restores; the first side attacks unless swapped. */
const simulatorStateSchema = z.object({
  v: z.literal(1),
  sides: z.tuple([sideSchema.nullable(), sideSchema.nullable()]),
  swapped: z.boolean(),
  matchup: matchupSettingsSchema.optional(),
  others: otherAttackersSchema.optional(),
})
export type SimulatorState = z.infer<typeof simulatorStateSchema>

const MAX_LENGTH = 8_000
/** Whether a link holds the whole matchup; one too long to open is never written into an address or kept. */
export const simulatorLinkFits = (shared: string) => shared.length <= MAX_LENGTH

export function encodeSimulatorState(state: SimulatorState) {
  return toBase64Url(new TextEncoder().encode(JSON.stringify(state)))
}

/** A link that does not decode to a valid matchup opens an empty simulator rather than a broken one. */
export function decodeSimulatorState(value: string | undefined): SimulatorState | null {
  if (!value || !simulatorLinkFits(value)) return null
  try {
    const parsed = simulatorStateSchema.safeParse(JSON.parse(new TextDecoder().decode(fromBase64Url(value))))
    return parsed.success ? parsed.data : null
  } catch {
    return null
  }
}

/** The main units, their rosters, and sides a link pairs, ignoring attached units and settings; null until both sides are chosen. */
export function simulatorPairing(shared: string) {
  const state = decodeSimulatorState(shared)
  if (!state?.sides.every(Boolean)) return null
  return JSON.stringify([
    state.swapped,
    state.sides.map((side) => [side!.catalogueId, side!.pick.entryId, ...(side!.roster ? [rosterSourceKey(side!.roster)] : [])]),
  ])
}

/** A link that defends with one unit of a roster, with the attacker still to pick. */
export function rosterMatchup(catalogueId: string, pick: SimulatorSide['pick'], source: SimulatorRosterSource, pickIndex: number) {
  return encodeSimulatorState({ v: 1, sides: [null, { catalogueId, pick, rules: {}, roster: { ...source, pickIndex } }], swapped: false })
}

/** A link that puts one datasheet on the chosen side, with the other side still to pick. */
export function datasheetMatchup(catalogueId: string, entryId: string, side: 'attacker' | 'defender') {
  const unit = { catalogueId, pick: { entryId, catalogueId }, rules: {} }
  return encodeSimulatorState({ v: 1, sides: side === 'attacker' ? [unit, null] : [null, unit], swapped: false })
}
