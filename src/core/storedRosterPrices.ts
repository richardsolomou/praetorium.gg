import { z } from 'zod'

export const ROSTER_PRICES_MAX = 100

const id = z.string().min(1).max(128)
const revision = z.string().min(1).max(200)

/**
 * Answers for the roster only while its version (`updatedAt`), input, catalogue and that catalogue's price revision all
 * still hold.
 */
export const storedRosterPriceSchema = z.strictObject({
  rosterId: id,
  userId: id,
  updatedAt: z.number().int().nonnegative(),
  catalogueId: z.string().min(1).max(200),
  input: z.string().min(1).max(100),
  revision,
  points: z.number().int().nullable(),
  problem: z.enum(['over-limit', 'not-legal']).nullable(),
})
export type StoredRosterPrice = z.infer<typeof storedRosterPriceSchema>

/** By catalogue ID (`priceRevisionFor`). */
export const priceRevisionsSchema = z.record(z.string().min(1).max(200), revision)
export type PriceRevisions = z.infer<typeof priceRevisionsSchema>

/** Rows at each roster's current version, read as `viewerId` may read them. */
export const rosterPriceLookupSchema = z.strictObject({ ids: z.array(id).max(ROSTER_PRICES_MAX), viewerId: id.nullable() })
export type RosterPriceLookup = z.infer<typeof rosterPriceLookupSchema>

/** Rosters after `after` by ID, public ones or every other. */
export const unpricedRostersSchema = z.strictObject({
  revisions: priceRevisionsSchema,
  publicOnly: z.boolean(),
  after: z.string().max(128),
  limit: z.number().int().min(1).max(ROSTER_PRICES_MAX),
})
export type UnpricedRostersQuery = z.infer<typeof unpricedRostersSchema>
