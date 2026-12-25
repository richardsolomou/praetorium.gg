import { z } from 'zod'
import { catalogueEditionId } from './catalogueEdition'

export const ARMY_SUMMARIES_MAX = 500

export const fieldedUnitSchema = z.object({
  entryId: z.string(),
  models: z.number().int().nullable(),
  wargear: z.record(z.string(), z.number()),
  enhancements: z.array(z.string()),
  unit: z.number().int(),
})

export const armySummarySchema = z.object({
  points: z.number().int().nullable(),
  problem: z.enum(['over-limit', 'not-legal']).nullable(),
  fielded: z.array(fieldedUnitSchema),
})
export type ArmySummary = z.infer<typeof armySummarySchema>

export const armySummaryLookupSchema = z.object({ key: z.string().min(1).max(200), userId: z.string().min(1).max(128) })
export type ArmySummaryLookup = z.infer<typeof armySummaryLookupSchema>

/**
 * Stored under a roster's ID, or `<battle token>:<player ID>` for a battle's army, with the fingerprint of everything
 * pricing read for it.
 */
export const storedArmySummarySchema = armySummarySchema.extend({
  ...armySummaryLookupSchema.shape,
  battleId: z.string().min(1).max(128).nullable(),
  fingerprint: z.string().min(1).max(100),
  catalogueId: z.string().min(1).max(200),
})
export type StoredArmySummary = z.infer<typeof storedArmySummarySchema>

type IndexedVersion = { id: string; isDefault: boolean; edition?: { id: string; status: 'preview' | 'released' | 'retired' } | null }

/**
 * A version this index does not name, as one a newer release added during a rolling deploy, is not known to be earlier or a
 * preview.
 */
export function onEarlierRulesVersion(factions: readonly Pick<IndexedVersion, 'isDefault' | 'edition'>[]) {
  const known = new Set(factions.flatMap(({ edition }) => (edition ? [edition.id] : [])))
  const live = new Set(
    factions.flatMap(({ isDefault, edition }) => (edition && (isDefault || edition.status === 'preview') ? [edition.id] : [])),
  )
  return (catalogueId: string) => {
    const version = catalogueEditionId(catalogueId)
    return version !== null && known.has(version) && !live.has(version)
  }
}

export type SummarisedVersion = 'earlier' | 'current' | null

/**
 * A plain book ID prices from the current data even where a rules version overrides that book; a preview changes until
 * released, so its summaries are never stored.
 */
export function summarisedVersions(factions: readonly IndexedVersion[]) {
  const earlier = onEarlierRulesVersion(factions)
  const current = new Set(factions.flatMap(({ id, isDefault, edition }) => (isDefault && edition?.status !== 'preview' ? [id] : [])))
  return (catalogueId: string): SummarisedVersion => {
    if (catalogueEditionId(catalogueId) === null || current.has(catalogueId)) return 'current'
    return earlier(catalogueId) ? 'earlier' : null
  }
}

/** For a battle's army, `battle_changes` revision is the one read with its digest. */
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

/** A battle's army keeps one on every rules version, a public roster on the current one and those before it. */
export const keepsSummary = (listing: ArmyListing, versions: (catalogueId: string) => SummarisedVersion) =>
  listing.battleId !== null || versions(listing.catalogueId) !== null

export const servesListing = (row: StoredArmySummary, fingerprint: string, versions: (catalogueId: string) => SummarisedVersion) =>
  row.fingerprint === fingerprint && (row.battleId !== null || versions(row.catalogueId) !== null)

/** Null when the roster's version keeps no summaries or the list could not be priced. */
export function summaryRow(
  listing: ArmyListing,
  priced: { catalogueId: string; fingerprint: string },
  summary: ArmySummary,
  versions: (catalogueId: string) => SummarisedVersion,
): StoredArmySummary | null {
  if (summary.points === null || !keepsSummary(listing, versions)) return null
  if (listing.battleId === null && versions(priced.catalogueId) === null) return null
  const { id: key, userId, battleId } = listing
  return { key, userId, battleId, fingerprint: priced.fingerprint, catalogueId: priced.catalogueId, ...summary }
}
