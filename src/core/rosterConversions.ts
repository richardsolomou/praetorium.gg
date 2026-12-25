import { z } from 'zod'
import { rosterPickSchema } from './commands'

export const ROSTER_CONVERSIONS_MAX = 20

const name = z.string().min(1).max(200)
const pick = z.number().int().nonnegative().max(1_000)
/** `name` is left out where the price knew only an ID, which the notice never prints. */
const atPickUnnamed = z.object({ pick, name: name.optional() })

/**
 * For the notice of a move off a retired rules version; a unit the list can no longer field has no card to open, so it is
 * named only, and the rest point at the pick that holds them.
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
    warlord: atPickUnnamed.extend({ cause: z.enum(['unit-retired', 'choice-retired', 'not-eligible']) }).nullable(),
  }),
  points: z
    .array(
      atPickUnnamed.extend({
        models: z.number().int().nonnegative().max(1_000),
        before: z.number().int().nonnegative().max(1_000_000),
        after: z.number().int().nonnegative().max(1_000_000),
      }),
    )
    .max(1_000),
  /**
   * Units whose default loadout the current rules changed but which kept what they were built with; the notice does not
   * show them.
   */
  carried: z.array(atPickUnnamed).max(1_000),
})
export type RosterConversionRecord = z.infer<typeof rosterConversionRecordSchema>

/** Each is written only while its stored row is still the one `updatedAt` names. */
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

/** For `scripts/convertRetiredRosters.ts`: each is written only while its row still stores what the script read (`read`). */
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
 * For `scripts/rewriteRosterIds.ts`: each is written only while its row, at the version `updatedAt` names, still stores
 * what the script read (`read`).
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
