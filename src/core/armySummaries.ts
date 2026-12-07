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
 * with whose it is, the fingerprint of everything pricing read for it and the catalogue it priced on, after any fold.
 */
export const storedArmySummarySchema = armySummarySchema.extend({
  ...armySummaryLookupSchema.shape,
  battleId: z.string().min(1).max(128).nullable(),
  fingerprint: z.string().min(1).max(100),
  catalogueId: z.string().min(1).max(200),
})
export type StoredArmySummary = z.infer<typeof storedArmySummarySchema>

/** The catalogue a list on this one prices on, after any fold of a retired rules version into another. */
export const pricingCatalogueId = (catalogueId: string) => currentRosterIds({ catalogueId, detachmentIds: [] }).catalogueId

/**
 * Whether a list priced on this catalogue is on a rules version this faction index names as before the current one and
 * not a preview, read after any fold, as pricing reads it. Only those public rosters' summaries are stored: a points update
 * reprices the current version in place, a preview changes until it is released, and a version this index does not name,
 * such as one a newer release added during a rolling deploy, is not known to be either.
 */
export function onEarlierRulesVersion(
  factions: readonly { isDefault: boolean; edition?: { id: string; status: 'preview' | 'released' | 'retired' } | null }[],
) {
  const known = new Set(factions.flatMap(({ edition }) => (edition ? [edition.id] : [])))
  const live = new Set(
    factions.flatMap(({ isDefault, edition }) => (edition && (isDefault || edition.status === 'preview') ? [edition.id] : [])),
  )
  return (catalogueId: string) => {
    const version = catalogueEditionId(pricingCatalogueId(catalogueId))
    return version !== null && known.has(version) && !live.has(version)
  }
}

/**
 * A list as Discover finds it: its key and owner, the catalogue it is listed under, and for a battle's army, its battle's
 * ID and its `battle_changes` revision when its digest was read.
 */
export type ArmyListing = { id: string; userId: string; catalogueId: string } & (
  | { battleId: null }
  | { battleId: string; revision: number }
)

/** A finished battle's army as its summary is kept, listed under the catalogue a copy of it prices on. */
export const playedListing = (army: {
  battle: string
  battleId: string
  revision: number
  player: { id: string }
  copied: { catalogueId: string }
}): ArmyListing & { battleId: string } => ({
  id: `${army.battle}:${army.player.id}`,
  userId: army.player.id,
  battleId: army.battleId,
  revision: army.revision,
  catalogueId: army.copied.catalogueId,
})

/**
 * Whether a list's summary is stored: a finished battle's army's on every rules version, since its fingerprint moves with
 * its log and every version's prices; a public roster's only on an earlier version, `earlier` read as its doc says.
 */
export const keepsSummary = (listing: ArmyListing, earlier: (catalogueId: string) => boolean) =>
  listing.battleId !== null || earlier(listing.catalogueId)

/** Whether a stored summary answers for a list whose pricing input has this fingerprint now, on a version still stored. */
export const servesListing = (row: StoredArmySummary, fingerprint: string, earlier: (catalogueId: string) => boolean) =>
  row.fingerprint === fingerprint && (row.battleId !== null || earlier(row.catalogueId))

/**
 * The row to store for a listing priced as `priced`, or null when a roster was listed or priced on a version priced
 * live, or the list could not be priced at all.
 */
export function summaryRow(
  listing: ArmyListing,
  priced: { catalogueId: string; fingerprint: string },
  summary: ArmySummary,
  earlier: (catalogueId: string) => boolean,
): StoredArmySummary | null {
  if (summary.points === null || !keepsSummary(listing, earlier)) return null
  if (listing.battleId === null && !earlier(priced.catalogueId)) return null
  const { id: key, userId, battleId } = listing
  return { key, userId, battleId, fingerprint: priced.fingerprint, catalogueId: pricingCatalogueId(priced.catalogueId), ...summary }
}
