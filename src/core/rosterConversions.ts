import { z } from 'zod'
import { rosterPickSchema } from './commands'

/** The most converted lists one transaction writes. */
export const ROSTER_CONVERSIONS_MAX = 20

const name = z.string().min(1).max(200)
const pick = z.number().int().nonnegative().max(1_000)
const atPick = z.object({ pick, name })
/** A unit the retired rules could not price has no name to store; the notice names it from the list's current price. */
const atPickUnnamed = z.object({ pick, name: name.optional() })

/**
 * What a list's move from a retired rules version to the current one changed, for its notice: points before and after,
 * the force disposition it lost, and what the player has to choose again. A unit the list can no longer field has no
 * card to open, so it is named only; the rest point at the pick that holds them.
 */
export const rosterConversionRecordSchema = z.object({
  pointsBefore: z.number().int().nonnegative().max(1_000_000),
  pointsAfter: z.number().int().nonnegative().max(1_000_000),
  dispositionBefore: z.string().max(200).nullable(),
  dispositionAfter: z.string().max(200).nullable(),
  repick: z.object({
    // Any entry ID a saved pick can hold, so a long one cannot fail a batch after earlier ones committed.
    units: z.array(z.object({ name: name.optional(), entryId: rosterPickSchema.shape.entryId.optional() })).max(1_000),
    enhancements: z.array(atPick).max(1_000),
    /** Units that took a default loadout the current rules changed and could not carry. */
    wargear: z.array(atPickUnnamed).max(1_000),
    detachments: z.array(z.object({ id: z.string().min(1).max(200), name: name.optional() })).max(20),
    /** Whether the Warlord's unit is gone, a saved choice on it is, or its unit can no longer be the Warlord. */
    warlord: atPickUnnamed.extend({ cause: z.enum(['unit-retired', 'choice-retired', 'not-eligible']) }).nullable(),
  }),
  /** Each kept unit whose points changed, for the notice's per-unit line. */
  points: z
    .array(
      atPickUnnamed.extend({
        models: z.number().int().nonnegative().max(1_000),
        before: z.number().int().nonnegative().max(1_000_000),
        after: z.number().int().nonnegative().max(1_000_000),
      }),
    )
    .max(1_000),
  /** Units that kept the default loadout they were built with, which the current rules changed; the notice does not show them. */
  carried: z.array(atPickUnnamed).max(1_000),
})
export type RosterConversionRecord = z.infer<typeof rosterConversionRecordSchema>

/** Converted lists, each written only while its stored row is still the one `updatedAt` names. */
export const rosterConversionsSchema = z
  .array(
    z.object({
      rosterId: z.string().min(1).max(200),
      userId: z.string().min(1).max(200),
      updatedAt: z.number().int().nonnegative(),
      catalogueId: z.string().min(1).max(200),
      detachmentIds: z.array(z.string().min(1).max(200)).max(20),
      borrowedDetachmentId: z.string().min(1).max(200).nullable(),
      disposition: z.string().min(1).max(200).nullable(),
      picks: z.string().max(1_000_000),
      record: rosterConversionRecordSchema,
    }),
  )
  .max(ROSTER_CONVERSIONS_MAX)
