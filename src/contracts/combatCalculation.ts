import { z } from 'zod'
import { combatSchema, MAX_FOCUS_FIRE_ATTACKERS } from '../core/combat'
import { battleArmy, combatLoadoutSchema, datasheetSchema, fielded, fieldedAt, fieldedOrCurrentIds, freezeStatus } from './schemas'
import { combatRuleChoicesSchema, matchupSettingsSchema } from './simulatorState'

export const COMBAT_BATCH_SIZE = 4
const afterLossesSchema = z
  .array(z.object({ units: z.array(z.string().max(400)).min(1).max(8), input: combatSchema }))
  .max(8)
  .optional()
/** Every attacker of a focus fire can both shoot and fight. */
const MAX_STEPS = MAX_FOCUS_FIRE_ATTACKERS * 2
const stepsSchema = z
  .object({ inputs: z.array(combatSchema).min(1).max(MAX_STEPS), afterLosses: z.array(afterLossesSchema).max(MAX_STEPS) })
  .refine(({ inputs, afterLosses }) => inputs.length === afterLosses.length, 'Each step names its own losses.')
export const combatRequestsSchema = z
  .array(
    z.object({
      ranged: combatSchema.nullable(),
      melee: combatSchema.nullable(),
      sequenceError: z.string().max(400).optional(),
      meleeAfterLosses: afterLossesSchema,
      sequence: z.object({ ranged: combatSchema, melee: combatSchema, meleeAfterLosses: afterLossesSchema }).optional(),
      steps: stepsSchema.optional(),
      breakdown: z.boolean().optional(),
    }),
  )
  .min(1)
  .max(COMBAT_BATCH_SIZE)

export const rosterCombatantsSchema = z
  .object({
    catalogueId: combatLoadoutSchema.shape.catalogueId,
    detachmentIds: combatLoadoutSchema.shape.detachmentIds,
    picks: combatLoadoutSchema.shape.picks,
    pickIndices: z.array(z.int().min(0).max(99)).min(1).max(100),
    inactivePicks: z.array(z.int().min(0).max(99)).max(100).default([]),
    fielded,
    fieldedAt,
    battle: battleArmy,
    /** Asks for the units with whether the battle's freeze of the army is still to come; a tab older than it reads them bare. */
    freezeStatus: freezeStatus,
  })
  .overwrite(fieldedOrCurrentIds)
  .refine(({ picks, pickIndices }) => pickIndices.every((index) => index < picks.length), 'A selected unit is missing.')

const matchupSideSchema = datasheetSchema.safeExtend({
  pickIndex: z.int().min(0).max(99),
  battle: z.undefined().optional(),
  /** The rule choices the player made, over each rule's own default. */
  rules: combatRuleChoicesSchema,
})
/** Two units no battle holds, and the matchup's settings, for the server to load, pick weapons for and calculate in one go. */
export const matchupEstimateSchema = matchupSettingsSchema.extend({ attacker: matchupSideSchema, defender: matchupSideSchema })
export type MatchupEstimateRequest = z.input<typeof matchupEstimateSchema>
