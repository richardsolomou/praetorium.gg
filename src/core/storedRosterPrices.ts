import { z } from 'zod'

/** The most stored roster prices one write or read takes. */
export const ROSTER_PRICES_MAX = 100

const id = z.string().min(1).max(128)
const revision = z.string().min(1).max(200)

/**
 * A saved roster's points and legality problem as priced at one version (`updatedAt`) from one input (`input`) on one
 * catalogue, under the revision of what that catalogue prices from. A row answers for the roster only while all still hold.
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

/** The current price revision of each catalogue a list prices on, by that catalogue's ID (`priceRevisionFor`). */
export const priceRevisionsSchema = z.record(z.string().min(1).max(200), revision)
export type PriceRevisions = z.infer<typeof priceRevisionsSchema>

/** Which stored prices to read: these rosters' rows at their current version, each read as `viewerId` may read it. */
export const rosterPriceLookupSchema = z.strictObject({ ids: z.array(id).max(ROSTER_PRICES_MAX), viewerId: id.nullable() })
export type RosterPriceLookup = z.infer<typeof rosterPriceLookupSchema>

/** One page of the background repricing's walk: rosters after `after` by ID, public ones or every other. */
export const unpricedRostersSchema = z.strictObject({
  revisions: priceRevisionsSchema,
  publicOnly: z.boolean(),
  /** Every roster of the walk, priced or not, so the walk can check each stored price's input, which SQL cannot read. */
  everyRoster: z.boolean().optional(),
  after: z.string().max(128),
  limit: z.number().int().min(1).max(ROSTER_PRICES_MAX),
})
export type UnpricedRostersQuery = z.infer<typeof unpricedRostersSchema>
