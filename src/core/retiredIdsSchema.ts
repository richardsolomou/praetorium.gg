import { z } from 'zod'

const replacementSchema = z.object({ id: z.string() })
/**
 * `count` turns a saved single choice into that many of the option, for a group that now holds several; `with` holds the
 * choices its new key sits under, which the saved pick never made.
 */
const optionSchema = z.object({
  key: z.string(),
  id: z.string(),
  count: z.number().int().positive().optional(),
  with: z.record(z.string(), z.string()).optional(),
})
const retiredSourceSchema = z.object({
  catalogues: z.record(z.string(), replacementSchema),
  detachments: z.record(z.string(), replacementSchema),
  datasheets: z.record(
    z.string(),
    replacementSchema.extend({
      choices: z.record(z.string(), z.record(z.string(), optionSchema)).optional(),
      toggles: z.record(z.string(), z.string()).optional(),
      fixedChoices: z.record(z.string(), z.array(z.string())).optional(),
    }),
  ),
})

export const retiredIdsSchema = z.record(z.string(), retiredSourceSchema)
export const rosterMigrationsSchema = z.record(
  z.string(),
  retiredSourceSchema.extend({
    fromSnapshot: z.string().regex(/^[a-f0-9]{64}$/),
    toSnapshot: z.string().regex(/^[a-f0-9]{64}$/),
    reason: z.string().min(1),
  }),
)
