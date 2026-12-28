import { z } from 'zod'
import { rosterPickSchema, vsPickSchema } from '../../src/core/commands'
import { FORMAT_RULE_IDS, OPTIONAL_RULE_IDS, pointsBudgetOf } from '../../src/core/battle'
import { ROSTER_SOURCES } from '../../src/core/savedRoster'
import { migrateStoredRoster } from '../../src/core/savedRosterMigrations'
import { calculateRosterPrice, savedRosterPriceInput, unavailablePriceSelections } from '../../src/shared/pricing'
import type { LoadedCatalogue } from '../../src/shared/catalogueIndex'
import type { LoadedRules } from '../../src/shared/rules'

const rosterSchema = z.strictObject({
  id: z.string().min(1).max(64),
  catalogueId: z.string().min(1).max(64),
  detachmentIds: z.array(z.string().max(128)).max(20),
  disposition: z.string().nullable(),
  limit: z.number().int().min(0).max(10_000),
  /** Absent from snapshots fetched before custom budgets existed. */
  pointsBudget: z.number().int().nullable().optional(),
  picks: z.array(rosterPickSchema.strict()).max(100),
  waivedRules: z.array(z.enum(FORMAT_RULE_IDS)),
  optionalRules: z.array(z.enum(OPTIONAL_RULE_IDS)),
  borrowedDetachmentId: z.string().nullable(),
  /** Absent from snapshots, which read every roster as saved before choices started on their printed default. */
  printedDefaults: z.boolean().optional(),
  /** Only in snapshots fetched while lists could be variants of another. */
  baseRosterId: z.string().nullable().optional(),
  source: z.enum(ROSTER_SOURCES),
  createdAt: z.number().int().nonnegative(),
  updatedAt: z.number().int().nonnegative(),
})
export const productionRosterSnapshotSchema = z
  .strictObject({
    version: z.literal(1),
    fetchedAt: z.number().int().nonnegative(),
    source: z.strictObject({ url: z.url(), database: z.string() }),
    rosters: z.array(rosterSchema).max(10_000),
  })
  .superRefine(({ rosters }, context) => {
    if (new Set(rosters.map((roster) => roster.id)).size !== rosters.length) {
      context.addIssue({ code: 'custom', message: 'Duplicate roster IDs' })
    }
  })
export type ProductionRosterSnapshot = z.infer<typeof productionRosterSnapshotSchema>
const unavailableSchema = z.object({
  pickIndex: z.number().int().nonnegative(),
  entryId: z.string(),
  kind: z.enum(['datasheet', 'choice', 'spread', 'toggle', 'vs']),
  key: z.string().optional(),
  optionId: z.string().optional(),
  vs: vsPickSchema.optional(),
})
const modelChangeSchema = z.object({ pickIndex: z.number().int().nonnegative(), saved: z.number(), current: z.number() })
const auditIdentitySchema = z.object({
  id: z.string(),
  available: z.boolean(),
  unavailable: z.array(unavailableSchema),
  unavailableDetachments: z.array(z.string()),
  modelCountChanges: z.array(modelChangeSchema),
  points: z.number().nullable(),
  limit: z.number(),
  errors: z.array(z.object({ entryId: z.string(), entryName: z.string(), message: z.string() })),
  detachmentError: z.string().nullable(),
})
export const rosterAuditBaselineSchema = z.object({
  fetchedAt: z.number(),
  source: productionRosterSnapshotSchema.shape.source,
  results: z.array(auditIdentitySchema).max(10_000),
})
type AuditIdentity = z.infer<typeof auditIdentitySchema>

export function compareRosterAudits(current: readonly AuditIdentity[], previous?: readonly AuditIdentity[]) {
  const baseline = previous && new Map(previous.map((result) => [result.id, result]))
  if (baseline && (baseline.size !== current.length || current.some((result) => !baseline.has(result.id))))
    throw new Error('Baseline roster IDs differ from the snapshot')
  return current.map((result) => {
    const old = baseline?.get(result.id)
    const newUnavailable = result.unavailable.filter(
      (problem) => !old?.unavailable.some((before) => JSON.stringify(before) === JSON.stringify(problem)),
    )
    const newUnavailableDetachments = result.unavailableDetachments.filter((id) => !old?.unavailableDetachments.includes(id))
    const newModelCountChanges = result.modelCountChanges.filter(
      (change) => !old?.modelCountChanges.some((before) => JSON.stringify(before) === JSON.stringify(change)),
    )
    const newErrors = result.errors.filter(
      (error) => !old?.errors.some((before) => before.entryId === error.entryId && before.message === error.message),
    )
    const newDetachmentError = result.detachmentError && result.detachmentError !== old?.detachmentError ? result.detachmentError : null
    const overLimit = result.points !== null && result.points > result.limit
    const newlyOverLimit = overLimit && (!old || old.points === null || old.points <= old.limit)
    return {
      id: result.id,
      newUnavailable,
      newUnavailableDetachments,
      newModelCountChanges,
      pointsChange: old && old.points !== result.points ? { before: old.points, after: result.points } : null,
      overLimit,
      newlyOverLimit,
      newErrors,
      newDetachmentError,
      regressed: Boolean(
        newUnavailable.length ||
        newUnavailableDetachments.length ||
        newModelCountChanges.length ||
        newlyOverLimit ||
        newErrors.length ||
        newDetachmentError ||
        (!result.available && (!baseline || old?.available)),
      ),
    }
  })
}

export const MAX_ROSTER_SNAPSHOT_BYTES = 64 * 1024 * 1024

/** A u64 column as a local production copy writes it, `{ $u64: "…" }`, or as a number or decimal string. */
export const u64 = (field: unknown) => Number(typeof field === 'object' && field !== null ? (field as { $u64: string }).$u64 : field)

/** As `migrateStoredRoster` reads it, with the IDs it stores. */
export function deployedRosterIds(stored: ProductionRosterSnapshot['rosters'][number]) {
  const row = migrateStoredRoster({
    name: '',
    catalogueId: stored.catalogueId,
    detachmentId: JSON.stringify(stored.detachmentIds),
    borrowedDetachmentId: stored.borrowedDetachmentId,
    picks: JSON.stringify(stored.picks),
    printedDefaults: stored.printedDefaults ?? null,
    updatedAt: stored.updatedAt,
  })
  return { ...stored, catalogueId: row.catalogueId, picks: JSON.parse(row.picks) as typeof stored.picks }
}

export function auditProductionRosters(
  snapshot: ProductionRosterSnapshot,
  catalogueFor: (id: string) => LoadedCatalogue | null,
  rulesFor: (id: string) => LoadedRules | null,
) {
  return snapshot.rosters.map((stored) => {
    const roster = deployedRosterIds(stored)
    const catalogue = catalogueFor(roster.catalogueId)
    const rules = rulesFor(roster.catalogueId)
    const price = calculateRosterPrice(savedRosterPriceInput(roster), catalogue, rules)
    return {
      id: stored.id,
      catalogueId: roster.catalogueId,
      migrated: JSON.stringify(stored) !== JSON.stringify(roster),
      revision: catalogue?.revision ?? null,
      available: Boolean(price),
      unavailable: unavailablePriceSelections(savedRosterPriceInput(roster), catalogue),
      unavailableDetachments: roster.detachmentIds.filter(
        (id) => !catalogue?.detachments.get(roster.catalogueId)?.options.some((option) => option.id === id),
      ),
      modelCountChanges:
        price?.units.flatMap((unit) => {
          const saved = roster.picks[unit.key]?.models
          return saved !== undefined && saved !== unit.size.models ? [{ pickIndex: unit.key, saved, current: unit.size.models }] : []
        }) ?? [],
      points: price?.points ?? null,
      limit: pointsBudgetOf(roster),
      errors: price?.errors ?? [],
      detachmentError: price?.detachmentError ?? null,
    }
  })
}
