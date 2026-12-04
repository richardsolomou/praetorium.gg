import { z } from 'zod'

/** The most summaries one read or write carries. */
export const ARMY_SUMMARIES_MAX = 500

const fieldedUnitSchema = z.object({
  entryId: z.string(),
  models: z.number().int().nullable(),
  wargear: z.record(z.string(), z.number()),
  enhancements: z.array(z.string()),
  unit: z.number().int(),
})

/**
 * What Discover and the Played tab show of a list beyond its saved fields: its total, why its rules version would not
 * field it, and each unit's loadout, which the loadout filters read.
 */
export const armySummarySchema = z.object({
  points: z.number().int().nullable(),
  problem: z.enum(['over-limit', 'not-legal']).nullable(),
  fielded: z.array(fieldedUnitSchema),
})
export type ArmySummary = z.infer<typeof armySummarySchema>

/**
 * A summary as stored: under a roster's ID or a battle army's `<battle token>:<player ID>`, with whose it is and the
 * save (`updated_at`) or play it was priced for.
 */
export const storedArmySummarySchema = armySummarySchema.extend({
  key: z.string().min(1).max(200),
  userId: z.string().min(1).max(128),
  updatedAt: z.number().int().nonnegative(),
})
export type StoredArmySummary = z.infer<typeof storedArmySummarySchema>
