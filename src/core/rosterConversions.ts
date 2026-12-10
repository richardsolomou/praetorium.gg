import { z } from 'zod'
import { rosterPickSchema } from './commands'

/** The most converted lists one transaction writes. */
export const ROSTER_CONVERSIONS_MAX = 20

const name = z.string().min(1).max(200)
const pick = z.number().int().nonnegative().max(1_000)
/** What a pick held, by the name the price gave it; none where the price could name it only by an ID, which the notice never prints. */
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
    enhancements: z.array(atPickUnnamed).max(1_000),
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

/**
 * Saved unit loadouts a script moves off a retired rules version (`scripts/convertRetiredRosters.ts`): each written only
 * while its row still stores the book, unit and joined units the script read (`read`).
 */
export const loadoutConversionsSchema = z
  .array(
    z.object({
      loadoutId: z.string().min(1).max(200),
      userId: z.string().min(1).max(200),
      read: z.object({
        catalogueId: z.string().min(1).max(200),
        pick: z.string().max(100_000),
        joined: z.string().max(100_000).nullable(),
      }),
      catalogueId: z.string().min(1).max(200),
      pick: z.string().max(100_000),
      joined: z.string().max(100_000).nullable(),
    }),
  )
  .max(ROSTER_CONVERSIONS_MAX)
export type LoadoutConversions = z.input<typeof loadoutConversionsSchema>

/**
 * Stored rosters a script rewrites to the IDs every read of them already gives (`scripts/rewriteRosterIds.ts`): each
 * written only while its row still stores, at the version `updatedAt` names, the book, Detachments, borrowed Detachment
 * and picks the script read (`read`).
 */
export const rosterIdRewritesSchema = z
  .array(
    z.object({
      rosterId: z.string().min(1).max(200),
      userId: z.string().min(1).max(200),
      updatedAt: z.number().int().nonnegative(),
      read: z.object({
        catalogueId: z.string().min(1).max(200),
        detachmentId: z.string().max(5_000).nullable(),
        borrowedDetachmentId: z.string().min(1).max(200).nullable(),
        picks: z.string().max(1_000_000),
      }),
      catalogueId: z.string().min(1).max(200),
      detachmentIds: z.array(z.string().min(1).max(200)).max(20),
      borrowedDetachmentId: z.string().min(1).max(200).nullable(),
      picks: z.string().max(1_000_000),
    }),
  )
  .max(ROSTER_CONVERSIONS_MAX)
