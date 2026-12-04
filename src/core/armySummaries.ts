import { z } from 'zod'
import { catalogueEditionId } from './catalogueEdition'
import { currentRosterIds } from './retiredCatalogueIds'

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

/** Who a summary may be read for: a list's key and its owner. */
export const armySummaryLookupSchema = z.object({ key: z.string().min(1).max(200), userId: z.string().min(1).max(128) })
export type ArmySummaryLookup = z.infer<typeof armySummaryLookupSchema>

/**
 * A summary as stored: under a roster's ID, or `<battle token>:<player ID>` with its battle's ID for a battle's army;
 * with whose it is, the revision it was priced for (a roster's `updated_at`, a battle's last command sequence) and the
 * catalogue it priced on, after any fold.
 */
export const storedArmySummarySchema = armySummarySchema.extend({
  ...armySummaryLookupSchema.shape,
  battleId: z.string().min(1).max(128).nullable(),
  revision: z.number().int().nonnegative(),
  catalogueId: z.string().min(1).max(200),
})
export type StoredArmySummary = z.infer<typeof storedArmySummarySchema>

/** The catalogue a list on this one prices on, after any fold of a retired rules version into another. */
export const pricingCatalogueId = (catalogueId: string) => currentRosterIds({ catalogueId, detachmentIds: [] }).catalogueId

/**
 * Whether a list priced on this catalogue is on a rules version before the current one, read after any fold, as pricing
 * reads it. Only those lists' summaries are stored: a points update reprices the current version in place.
 */
export function onEarlierRulesVersion(factions: readonly { isDefault: boolean; edition?: { id: string } | null }[]) {
  const current = new Set(factions.flatMap((faction) => (faction.isDefault && faction.edition ? [faction.edition.id] : [])))
  return (catalogueId: string) => {
    const version = catalogueEditionId(pricingCatalogueId(catalogueId))
    return version !== null && !current.has(version)
  }
}

/**
 * A list as Discover finds it: its key and owner, its battle's ID for a battle's army, its revision (a roster's
 * `updatedAt`, a battle's last command sequence) and the catalogue it is listed under.
 */
export type ArmyListing = { id: string; userId: string; battleId: string | null; updatedAt: number; catalogueId: string }

/** A finished battle's army as its summary is kept, listed under the catalogue a copy of it prices on. */
export const playedListing = (army: {
  battle: string
  battleId: string
  player: { id: string }
  revision: number
  copied: { catalogueId: string }
}): ArmyListing => ({
  id: `${army.battle}:${army.player.id}`,
  userId: army.player.id,
  battleId: army.battleId,
  updatedAt: army.revision,
  catalogueId: army.copied.catalogueId,
})

/**
 * Whether a stored summary answers for this listing: priced at its revision, on the catalogue the listing prices on today,
 * so a fold added since it was stored sends it to be priced again, and on a version still before the current one.
 */
export const servesListing = (listing: ArmyListing, row: StoredArmySummary, earlier: (catalogueId: string) => boolean) =>
  row.revision === listing.updatedAt && row.catalogueId === pricingCatalogueId(listing.catalogueId) && earlier(row.catalogueId)

/**
 * The row to store for a listing priced as `priced`, or null: one priced from a later revision than it was listed at, or
 * listed or priced on the current rules version, would be served wrong once stored.
 */
export function summaryRow(
  listing: ArmyListing,
  priced: { catalogueId: string; updatedAt: number },
  summary: ArmySummary,
  earlier: (catalogueId: string) => boolean,
): StoredArmySummary | null {
  if (priced.updatedAt !== listing.updatedAt || !earlier(listing.catalogueId) || !earlier(priced.catalogueId)) return null
  const { id: key, userId, battleId, updatedAt: revision } = listing
  return { key, userId, battleId, revision, catalogueId: pricingCatalogueId(priced.catalogueId), ...summary }
}
