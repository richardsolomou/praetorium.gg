import { z } from 'zod'
import { ROSTER_SOURCES, ROSTER_VISIBILITIES, type RosterSource, type RosterVisibility } from '../../core/savedRoster'
import { ROSTER_LIBRARY_BATCH_SIZE, type RosterBatchAction } from '../../core/rosterLibrary'
import { ROSTER_DISCOVERY_MAX_PAGE_SIZE, rosterDiscoveryCursorSchema, type RosterDiscoveryQuery } from '../../core/rosterDiscovery'
import type { RosterPointsMark } from '../../core/rosterPointsMarks'
import { type ArmySummaryLookup, storedArmySummarySchema, type StoredArmySummary } from '../../core/armySummaries'
import { rosterConversionRecordSchema } from '../../core/rosterConversions'
import {
  ROSTER_PRICES_MAX,
  type RosterPriceLookup,
  storedRosterPriceSchema,
  type StoredRosterPrice,
  type UnpricedRostersQuery,
} from '../../core/storedRosterPrices'
import type { ProductBase } from './client'
import { ROSTER_REVISIONS_PAGE_SIZE, type RosterSession } from '../../core/rosterRevisions'
import { rankedRosterEngagementSchema, rosterEngagementSchema, type TrendingCursor } from '../../core/rosterTrending'

const rosterRow = z.object({
  id: z.string(),
  userId: z.string(),
  name: z.string(),
  automaticName: z.boolean(),
  catalogueId: z.string(),
  detachmentId: z.string().nullable(),
  disposition: z.string().nullable(),
  limit: z.number().int(),
  pointsBudget: z.number().int().nullable(),
  picks: z.string(),
  prep: z.string().nullable(),
  tags: z.string(),
  waivedRules: z.string(),
  optionalRules: z.string(),
  borrowedDetachmentId: z.string().nullable(),
  locked: z.boolean(),
  // Rows saved before archiving existed hold no value, which reads as active.
  archived: z
    .boolean()
    .nullish()
    .transform((archived) => archived === true),
  sharingDeclined: z
    .boolean()
    .nullish()
    .transform((declined) => declined === true),
  printedDefaults: z
    .boolean()
    .nullish()
    .transform((printed) => printed === true),
  copiedFromRosterId: z.string().nullable(),
  startingPlanShown: z.boolean().nullish(),
  visibility: z.enum(ROSTER_VISIBILITIES),
  source: z.enum(ROSTER_SOURCES),
  createdAt: z.number().int(),
  updatedAt: z.number().int(),
})

const rosterPointsMark = z.object({
  rosterId: z.string(),
  userId: z.string(),
  revision: z.string(),
  updatedAt: z.number().int(),
  points: z.number().int(),
})

const armySummaryRow = storedArmySummarySchema.extend({
  fielded: z
    .string()
    .transform((text) => JSON.parse(text) as unknown)
    .pipe(storedArmySummarySchema.shape.fielded),
})

const rosterSummaryRow = rosterRow
  .omit({
    userId: true,
    picks: true,
    prep: true,
    tags: true,
    copiedFromRosterId: true,
  })
  .extend({
    unitCount: z.number().int().nonnegative(),
  })
/** A server from before made-from links sends none. */
const ownRosterSummaryRow = rosterSummaryRow.extend({
  madeFrom: z
    .string()
    .nullish()
    .transform((id) => id ?? null),
})
const lentRosterRow = rosterSummaryRow.extend({ ownerId: z.string(), lentAt: z.number().int(), picks: z.string() })

type SaveRosterInput = {
  id: string
  userId: string
  name: string
  automaticName?: boolean
  catalogueId: string
  detachmentId: string | null
  disposition: string | null
  limit: number
  /** Omitted by a client that predates custom budgets, which keeps the stored budget. */
  pointsBudget?: number | null
  picks: string
  prep: string | null
  tags: string
  waivedRules: string
  optionalRules?: string
  borrowedDetachmentId?: string | null
  copiedFromRosterId?: string | null
  /** Sent by code that starts a choice on its printed default; without it the product database keeps each unit on its cheapest. */
  printedDefaults?: boolean
  /** Sent by code that reads the abilities a customisation takes away; without it the product database keeps the stored ones. */
  removedAbilities?: boolean
  /** Sent by code that reads a unit's customisation; without it the product database keeps each unit's stored one. */
  customUnits?: boolean
  combatPatrols?: boolean
  /** Sent by code that reads a pick's `startsIn`; without it the product database keeps each unit's stored one. */
  startingPlans?: boolean
  /** Omitted by code that says nothing of it, which keeps the stored choice. */
  startingPlanShown?: boolean | null
  visibility: RosterVisibility
  source: RosterSource
  /** The version the save was written against; a roster saved since comes back `stale` and is left as it is. */
  expectedUpdatedAt?: number
  /** The edit session the save belongs to, which decides whether it extends the newest version or starts one. */
  session?: RosterSession | null
  /** The version the editor read (null for none yet); a list at another one comes back `stale`. */
  expectedRevision?: string | null
  now: number
}

/** Lists made standalone, lists given their group's tags, and lists past the tagged-list cap left untagged. */
const flattenCounts = z.object({
  lists: z.number().int().nonnegative(),
  tagged: z.number().int().nonnegative(),
  untagged: z.number().int().nonnegative(),
})

const revisionRow = z.object({
  id: z.string(),
  position: z.number().int().positive(),
  kind: z.enum(['edit', 'baseline', 'restore']),
  name: z.string().nullable(),
  sessionId: z.string().nullable(),
  startedAt: z.number().int(),
  endedAt: z.number().int(),
  content: z.string(),
})
export type RosterRevisionRow = z.infer<typeof revisionRow>

export function withRosters<B extends ProductBase>(Base: B) {
  return class RosterOperations extends Base {
    async recordRosterEngagement(listKey: string, reader: string, list: string, kept: boolean) {
      await this.call('record_roster_engagement', [listKey, reader, list, kept])
    }

    async deleteRosterEngagement(reader: string) {
      await this.call('delete_roster_engagement', [reader])
    }

    async rosterEngagementCounts(keys: string[]) {
      return this.read('roster_engagement_counts', [keys], z.array(rosterEngagementSchema.nullable()))
    }

    async rankedRosterActivity(before: TrendingCursor | null) {
      return this.read('ranked_roster_activity', [JSON.stringify(before)], z.array(rankedRosterEngagementSchema))
    }

    async roster(id: string) {
      return (await this.read('roster_by_id', [id], rosterRow.nullable())) ?? undefined
    }

    async rostersByUser(userId: string) {
      return this.readRosters(userId, false, 1_000)
    }

    async rostersByIds(userId: string, ids: string[]) {
      return this.read('rosters_by_ids', [userId, ids], z.array(rosterRow).max(ROSTER_LIBRARY_BATCH_SIZE))
    }

    async homeRostersByUser(userId: string) {
      return this.read(
        'home_rosters_by_user',
        [userId],
        z.object({ count: z.number().int().nonnegative(), rows: z.array(rosterRow).max(5) }),
      )
    }

    async publicRostersByUser(userId: string, limit: number) {
      return this.readRosters(userId, true, limit)
    }

    async discoverRosters(query: RosterDiscoveryQuery) {
      return this.read(
        'discover_rosters',
        [JSON.stringify(query)],
        z.object({
          rows: z.array(rosterRow).max(ROSTER_DISCOVERY_MAX_PAGE_SIZE),
          total: z.number().int().nonnegative(),
          nextCursor: rosterDiscoveryCursorSchema.nullable(),
          groups: z
            .array(
              z.object({
                catalogueId: z.string(),
                detachmentId: z.string().nullable(),
                limit: z.number().int(),
                disposition: z.string().nullable(),
                ownerId: z.string().nullable(),
                count: z.number().int().positive(),
              }),
            )
            .optional(),
        }),
      )
    }

    async discoverableRosterVersions() {
      return this.read('discoverable_roster_versions', [], z.array(z.object({ id: z.string(), version: z.string() })))
    }

    async discoverableRostersByIds(ids: readonly string[]) {
      return this.read('discoverable_rosters_by_ids', [ids], z.array(rosterRow).max(ROSTER_DISCOVERY_MAX_PAGE_SIZE))
    }

    async rosterSummariesByUser(userId: string) {
      return this.read('roster_summaries_by_user', [userId], z.array(ownRosterSummaryRow).max(1_000))
    }

    private async readRosters(userId: string, publicOnly: boolean, limit: number) {
      return this.read('rosters_by_user', [userId, publicOnly, limit], z.array(rosterRow))
    }

    async syncRoster(input: {
      row: string
      operationId: string
      fingerprint: string
      expectedVersion: number | null
      deleted: boolean
      expectedRevision?: string | null
    }) {
      return this.read(
        'sync_roster',
        [JSON.stringify(input)],
        z.discriminatedUnion('outcome', [
          z.object({
            outcome: z.literal('applied'),
            version: z.number().int().nonnegative(),
            deleted: z.boolean(),
            lifecycle: z.enum(['created', 'deleted']).nullable(),
          }),
          z.object({
            outcome: z.enum(['conflict', 'refused']),
            cause: z.enum(['not-owned', 'locked', 'stale', 'exists', 'deleted']).optional(),
            message: z.string(),
          }),
        ]),
      )
    }

    async saveRoster(input: SaveRosterInput) {
      const outcome = await this.read(
        'save_roster',
        [
          JSON.stringify({
            ...input,
            optionalRules: input.optionalRules ?? '[]',
            borrowedDetachmentId: input.borrowedDetachmentId ?? null,
            printedDefaults: input.printedDefaults === true ? true : undefined,
            removedAbilities: input.removedAbilities === true ? true : undefined,
            customUnits: input.customUnits === true ? true : undefined,
            combatPatrols: input.combatPatrols === true ? true : undefined,
            startingPlans: input.startingPlans === true ? true : undefined,
          }),
        ],
        z.object({
          outcome: z.enum(['inserted', 'updated', 'forbidden', 'locked', 'stale']),
          revision: z.string().nullable(),
          updatedAt: z.number().int().nonnegative().nullable(),
        }),
      )
      return outcome.outcome === 'forbidden' ? null : outcome
    }

    async rosterRevisions(rosterId: string, userId: string, before?: number) {
      return this.read(
        'roster_revisions_by_roster',
        [rosterId, userId, before ?? null],
        z
          .object({
            current: z.string(),
            updatedAt: z.number().int(),
            locked: z.boolean(),
            revisions: z.array(revisionRow).max(ROSTER_REVISIONS_PAGE_SIZE),
            older: revisionRow.nullable(),
          })
          .nullable(),
      )
    }

    async headRosterRevision(rosterId: string, userId: string) {
      return this.read('head_roster_revision', [rosterId, userId], z.string().nullable())
    }

    async rosterRevision(id: string, userId: string) {
      return this.read(
        'roster_revision_by_id',
        [id, userId],
        z.object({ revision: revisionRow, rosterId: z.string(), rosterName: z.string(), current: z.boolean() }).nullable(),
      )
    }

    async nameRosterRevision(id: string, userId: string, name: string) {
      return this.read('name_roster_revision', [id, userId, name], z.boolean())
    }

    async restoreRosterRevision(id: string, userId: string, expectedUpdatedAt: number, now: number) {
      return this.read(
        'restore_roster_revision',
        [id, userId, expectedUpdatedAt, now],
        z.discriminatedUnion('outcome', [
          z.object({ outcome: z.literal('restored'), rosterId: z.string(), updatedAt: z.number().int() }),
          z.object({ outcome: z.enum(['missing', 'locked', 'stale']) }),
        ]),
      )
    }

    async usersWithRosterVariants(after: string) {
      return this.read('users_with_roster_variants', [after], z.array(z.string()).max(1_000))
    }

    async flattenRosterVariants(userId: string, now: number) {
      return this.read('flatten_roster_variants', [userId, now], flattenCounts)
    }

    async rosterVariantsSeparated(userId: string) {
      return this.read('roster_variants_separated', [userId], z.boolean())
    }

    async rosterVariantsOf(userId: string) {
      return this.read('roster_variants_of', [userId], flattenCounts)
    }

    async setRosterVisibility(id: string, userId: string, visibility: RosterVisibility, now: number) {
      return this.read('set_roster_visibility', [id, userId, visibility, now], z.boolean())
    }

    async setRosterLocked(id: string, userId: string, locked: boolean, now: number) {
      return this.read('set_roster_locked', [id, userId, locked, now], z.boolean())
    }

    async setRosterArchived(id: string, userId: string, archived: boolean, now: number) {
      return this.read('set_roster_archived', [id, userId, archived, now], z.boolean())
    }

    /** Stores nothing once the roster has moved on from `read`. */
    async keepRosterTranslations(id: string, userId: string, picks: readonly unknown[], read: { picks: string; updatedAt: number }) {
      return this.read('keep_roster_translations', [id, userId, JSON.stringify(picks), read.picks, read.updatedAt], z.boolean())
    }

    async declineRosterSharing(id: string, userId: string) {
      return this.read('decline_roster_sharing', [id, userId], z.boolean())
    }

    /** Null, with nothing changed, when one roster is not the player's. */
    async changeRosters(ids: readonly string[], userId: string, action: RosterBatchAction, now: number) {
      return this.read(
        'change_rosters',
        [[...ids], userId, action, now],
        z.array(z.object({ id: z.string(), updatedAt: z.number().int().nonnegative() })).nullable(),
      )
    }

    async deleteRoster(id: string, userId: string) {
      await this.call('delete_roster', [id, userId])
    }

    async lendRoster(rosterId: string, ownerId: string, borrowerId: string, now: number) {
      return this.read('lend_roster', [rosterId, ownerId, borrowerId, now], z.enum(['lent', 'forbidden', 'not-friends', 'too-many']))
    }

    async endRosterLoan(rosterId: string, userId: string, borrowerId: string) {
      return this.read('end_roster_loan', [rosterId, userId, borrowerId], z.boolean())
    }

    async rosterLoansByRoster(rosterId: string, ownerId: string) {
      return this.read(
        'roster_loans_by_roster',
        [rosterId, ownerId],
        z.array(z.object({ borrowerId: z.string(), lentAt: z.number().int() })),
      )
    }

    async usableRoster(id: string, userId: string) {
      return this.read('usable_roster', [id, userId], z.object({ roster: rosterRow, lentBy: z.string().nullable() }).nullable())
    }

    async rosterConversion(rosterId: string, userId: string) {
      return this.read(
        'roster_conversion_for',
        [rosterId, userId],
        rosterConversionRecordSchema.extend({ convertedAt: z.number().int() }).nullable(),
      )
    }

    async rostersLentTo(userId: string) {
      return this.read('rosters_lent_to', [userId], z.array(lentRosterRow).max(1_000))
    }

    async pushRosters(after: string, limit: number) {
      return this.read(
        'push_rosters',
        [after, limit],
        z.object({
          rosters: z.array(rosterRow),
          marks: z.array(rosterPointsMark),
          next: z.string().nullable(),
        }),
      )
    }

    /** Each summary is found only under its own owner. */
    async armySummaries(lookups: readonly ArmySummaryLookup[]) {
      if (!lookups.length) return []
      return this.read('look_up_army_summaries', [JSON.stringify(lookups)], z.array(armySummaryRow))
    }

    async armySummaryCount() {
      return this.read('army_summary_count', [], z.number().int().nonnegative())
    }

    async storeArmySummaries(rows: readonly StoredArmySummary[]) {
      if (rows.length) await this.call('store_army_summaries', [JSON.stringify(rows)])
    }

    /** Prices whose roster version is current, whatever revision they were priced under. */
    async rosterPrices(lookup: RosterPriceLookup) {
      if (!lookup.ids.length) return []
      return this.read('look_up_roster_prices', [JSON.stringify(lookup)], z.array(storedRosterPriceSchema).max(ROSTER_PRICES_MAX))
    }

    async storeRosterPrices(rows: readonly StoredRosterPrice[]) {
      if (rows.length) await this.call('store_roster_prices', [JSON.stringify(rows)])
    }

    async deleteOrphanRosterPrices() {
      return this.read('delete_orphan_roster_prices', [], z.number().int().nonnegative())
    }

    async unpricedRosters(query: UnpricedRostersQuery) {
      return this.read(
        'unpriced_rosters',
        [JSON.stringify(query)],
        z.object({ rows: z.array(rosterRow).max(query.limit), next: z.string().nullable() }),
      )
    }

    /** Records the revision even with no marks to store. */
    async replaceRosterPointsMarks(catalogueRevision: string, marks: readonly RosterPointsMark[]) {
      return this.read('replace_roster_points_marks', [catalogueRevision, JSON.stringify(marks)], z.array(rosterPointsMark))
    }
  }
}
