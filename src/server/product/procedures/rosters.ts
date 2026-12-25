import { and, desc, eq, gt, inArray, isNull, ne, notExists, or, sql } from 'drizzle-orm'
import { z } from 'zod'
import { MAX_COLLECTION_DATASHEETS, MAX_COLLECTION_MODELS, MAX_COUNTS_AS, boundedProgress, countsAsList } from '../../../core/collection'
import { MAX_DATASHEET_PHOTOS, rankCollectionPhotos } from '../../../core/collectionPhotos'
import { customPointsBudget, pointsBudgetError } from '../../../core/battle'
import { discoveryPage, ROSTER_DISCOVERY_MAX_PAGE_SIZE, rosterDiscoveryQuerySchema } from '../../../core/rosterDiscovery'
import {
  type PriceRevisions,
  ROSTER_PRICES_MAX,
  rosterPriceLookupSchema,
  storedRosterPriceSchema,
  unpricedRostersSchema,
} from '../../../core/storedRosterPrices'
import { ROSTER_BATCH_ACTIONS, ROSTER_BATCH_CHANGES, ROSTER_BATCH_MAX, ROSTER_LIBRARY_BATCH_SIZE } from '../../../core/rosterLibrary'
import { ARMY_SUMMARIES_MAX, armySummaryLookupSchema, type StoredArmySummary, storedArmySummarySchema } from '../../../core/armySummaries'
import { lockedRosterRefusal, storedRosterContent } from '../../../core/rosterLock'
import { detachmentIds, ROSTER_VISIBILITIES } from '../../../core/savedRoster'
import { migrateStoredRoster } from '../../../core/savedRosterMigrations'
import { picksHoldingRecords } from '../../../core/frozenPicks'
import { picksKeepingCustom, picksKeepingRemoved } from '../../../core/customUnits'
import { isPatrolList } from '../../../core/combatPatrol'
import { orderVariantGroup } from '../../../core/rosterVariants'
import { picksSchema } from '../../../contracts/schemas'
import type * as schema from '../../../db/schema'
import { rosterPrices, rosters } from '../../../db/schema'
import { pricingFingerprint } from '../../pricingFingerprint'
import { rosterFromRow } from '../../rosterPersistence'
import { SenderError, t, type Context, type RowOf, procedure, readProcedure } from '../runtime'
import {
  ROSTER_LOANS_PER_ROSTER,
  acceptedFriendIds,
  activeLoan,
  addToCollectionIn,
  adoptRosterReminders,
  decodePayload,
  endLoan,
  endLoans,
  friendshipBetween,
  idInput,
  keepVariantsTagged,
  moveHeartsToFavourites,
  pageCursorInput,
  playedInPublic,
  parseRoster,
  recheckAchievements,
  removeFromCollectionIn,
  safeNumber,
  setCollectionCountsAsIn,
  setCollectionModelsIn,
  setCollectionProgressIn,
  setCollectionWantedIn,
  moveCollectionWishesIn,
  touchAdmin,
  touchBorrowers,
  touchProduct,
  touchPublic,
  productValue,
  validId,
} from '.'

export const rosterById = readProcedure({ id: t.string() }, async (tx, { id }) => {
  if (!validId(id)) throw new SenderError('Invalid roster ID')
  return await tx.db.rosters.id.find(id)
})

/** The full rows of these rosters, in the order given. */
async function rostersInOrder(ctx: Context, ids: readonly string[]) {
  const found = new Map((await ctx.db.rosters.id.filterAny(ids)).map((row) => [row.id, row]))
  return ids.flatMap((id) => found.get(id) ?? [])
}

export const rostersByUser = readProcedure(
  { userId: t.string(), publicOnly: t.bool(), limit: t.u32() },
  async (tx, { userId, publicOnly, limit }) => {
    if (!validId(userId) || limit < 1 || limit > 1_000) throw new SenderError('Invalid roster query')
    const rows = (await tx.db.rosterHeaders.userId.filter(userId))
      .filter((row) => !publicOnly || row.visibility === 'public')
      .sort((left, right) => (right.createdAt > left.createdAt ? 1 : right.createdAt < left.createdAt ? -1 : 0))
    if (!publicOnly && rows.length > limit) throw new SenderError('Roster list exceeds the supported limit')
    return rostersInOrder(
      tx,
      rows.slice(0, limit).map((row) => row.id),
    )
  },
)

/** A Combat Patrol is nobody's own list, so whatever reads the lists anyone can discover leaves it out. */
const takesPatrol = (row: { detachmentId?: string | null }) => isPatrolList({ detachmentIds: detachmentIds(row.detachmentId) })

/** The longest discovery query parsed; one with every filter and the price revisions stays far below it. */
const ROSTER_DISCOVERY_MAX_PAYLOAD = 200_000

export const discoverRosters = readProcedure({ payload: t.string() }, async (tx, { payload }) => {
  if (payload.length > ROSTER_DISCOVERY_MAX_PAYLOAD) throw new SenderError('Invalid roster discovery')
  const query = decodePayload(rosterDiscoveryQuerySchema, payload, 'Invalid roster discovery')
  const { audience, viewerId, inPointsRangeUnder } = query
  if (audience === 'friends' && !viewerId) throw new SenderError('Invalid roster discovery')
  const outside = inPointsRangeUnder ? await outsidePointsRange(tx, inPointsRangeUnder) : null
  // A list with a custom unit stays on its owner's profile and link but is never discovered, counted or trending. Friends
  // still see each other's Combat Patrols.
  const rows = (await tx.db.rosterHeaders.visibility.filter('public'))
    .filter((row) => !row.hasCustomUnits && !outside?.has(row.id) && !(audience === 'public' && takesPatrol(row)))
    .map((row) => ({ ...row, createdAt: safeNumber(row.createdAt), updatedAt: safeNumber(row.updatedAt) }))
  const page = discoveryPage(rows, query, audience === 'friends' ? await acceptedFriendIds(tx, viewerId!) : undefined)
  const full = await rostersInOrder(
    tx,
    page.rows.map((row) => row.id),
  )
  return { ...page, rows: full.map((row) => ({ ...row, createdAt: safeNumber(row.createdAt), updatedAt: safeNumber(row.updatedAt) })) }
})

/**
 * Every public roster `discoverRosters` lists for a signed-out reader, by ID, most recently saved first, for a reader of
 * them all to take a batch at a time with `discoverableRostersByIds`: a page of `discoverRosters` reads every public
 * roster's columns to find its own. `version` is the transaction that last wrote the row, so a reader that kept what it
 * read at one version has it still: `updatedAt` stays when a roster's translations rewrite its picks.
 */
export const discoverableRosterVersions = readProcedure({}, async (tx) => {
  const rows = await tx.sql
    .select({ id: rosters.id, version: sql<string>`xmin::text`, detachmentId: rosters.detachmentId })
    .from(rosters)
    .where(and(eq(rosters.visibility, 'public'), sql`${rosters.hasCustomUnits} is not true`))
    .orderBy(desc(rosters.updatedAt), rosters.id)
  return rows.flatMap((row) => (takesPatrol(row) ? [] : [{ id: row.id, version: row.version }]))
})

/** Those of these rosters `discoverRosters` would still list, in the order given: one made private or deleted since is left out. */
export const discoverableRostersByIds = readProcedure({ ids: t.array(t.string()) }, async (tx, { ids }) => {
  if (!ids.length || ids.length > ROSTER_DISCOVERY_MAX_PAGE_SIZE || ids.some((id) => !validId(id)))
    throw new SenderError('Invalid roster query')
  return (await rostersInOrder(tx, ids)).filter((row) => row.visibility === 'public' && !row.hasCustomUnits && !takesPatrol(row))
})

/** A stored price's revision is the one its catalogue prices under now, read from `revisions` by its catalogue's ID. */
const currentRevision = (revisions: PriceRevisions) =>
  eq(rosterPrices.revision, sql`(${JSON.stringify(revisions)}::jsonb ->> ${rosterPrices.catalogueId})`)

/**
 * The public rosters whose stored price answers for their current version and picks under their catalogue's current
 * revision and falls outside the points range Discover shows (`spendsItsPoints`, in the same tenths): under 90% or over
 * 110% of their points cap, or unpriceable. A roster with no such price is not here, so its reader prices it and checks it
 * itself. The picks are compared here, not in SQL: a release without this table can rewrite a roster's picks at the same
 * version, as its translations do, and only the fingerprint the price was stored with shows that.
 */
async function outsidePointsRange(tx: Context, revisions: PriceRevisions) {
  // In bigint, as ten times a price or eleven times a cap can pass the integer columns' range.
  const cap = sql`coalesce(${rosters.pointsBudget}, ${rosters.limit})::bigint`
  const points = sql`${rosterPrices.points}::bigint`
  const found = await tx.sql
    .select({ roster: rosters, input: rosterPrices.input, catalogueId: rosterPrices.catalogueId })
    .from(rosterPrices)
    .innerJoin(rosters, and(eq(rosters.id, rosterPrices.rosterId), eq(rosters.updatedAt, rosterPrices.updatedAt)))
    .where(
      and(
        eq(rosters.visibility, 'public'),
        currentRevision(revisions),
        or(isNull(rosterPrices.points), sql`${points} * 10 < ${cap} * 9`, sql`${points} * 10 > ${cap} * 11`),
      ),
    )
  return new Set(found.flatMap((row) => (answers(row) ? [row.roster.id] : [])))
}

/**
 * Whether a stored price still answers for its roster as its reader would take it: priced from these picks on this
 * roster's own catalogue, whose revision is the one checked. Picks that no longer read leave the roster to its reader.
 */
function answers({ roster, input, catalogueId }: { roster: typeof rosters.$inferSelect; input: string; catalogueId: string }) {
  try {
    return catalogueId === roster.catalogueId && pricedInput(roster) === input
  } catch {
    return false
  }
}

/**
 * The stored prices of these rosters priced at each one's current version: of public rosters for anybody, and of a
 * signed-in reader's own at any visibility. The reader checks each one's revision, which only it can read.
 */
export const lookUpRosterPrices = readProcedure({ lookup: t.string() }, async (tx, input) => {
  const { ids, viewerId } = decodePayload(rosterPriceLookupSchema, input.lookup, 'Invalid roster prices')
  if (!ids.length) return []
  const readable = viewerId ? or(eq(rosters.visibility, 'public'), eq(rosters.userId, viewerId)) : eq(rosters.visibility, 'public')
  return tx.sql
    .select({
      rosterId: rosterPrices.rosterId,
      userId: rosterPrices.userId,
      updatedAt: rosterPrices.updatedAt,
      catalogueId: rosterPrices.catalogueId,
      input: rosterPrices.input,
      revision: rosterPrices.revision,
      points: rosterPrices.points,
      problem: rosterPrices.problem,
    })
    .from(rosterPrices)
    .innerJoin(
      rosters,
      and(eq(rosters.id, rosterPrices.rosterId), eq(rosters.userId, rosterPrices.userId), eq(rosters.updatedAt, rosterPrices.updatedAt)),
    )
    .where(and(inArray(rosterPrices.rosterId, ids), readable))
})

/** What a price of this stored roster must have been priced from (`pricingFingerprint`), read as the server reads it. */
const pricedInput = (roster: typeof rosters.$inferSelect) =>
  pricingFingerprint(rosterFromRow(productValue(roster) as Parameters<typeof rosterFromRow>[0]), null)

/**
 * Stores each price whose roster is still its owner's, at the version and with the picks it was priced from; one deleted,
 * saved, or given its translations since is left out. The rosters are read for share, so a delete or a translation racing
 * this write waits for it and then deletes what it wrote.
 */
export const storeRosterPrices = procedure({ rows: t.string() }, async (tx, input) => {
  const rows = decodePayload(storedRosterPriceSchema.array().max(ROSTER_PRICES_MAX), input.rows, 'Invalid roster prices')
  if (!rows.length) return
  const held = await tx.sql
    .select()
    .from(rosters)
    .where(
      inArray(
        rosters.id,
        rows.map((row) => row.rosterId),
      ),
    )
    .for('share')
  const versions = new Map(held.map((roster) => [roster.id, roster]))
  // One row per roster, since one statement cannot write a row twice.
  const kept = new Map(
    rows.flatMap((row) => {
      const roster = versions.get(row.rosterId)
      return roster?.userId === row.userId && roster.updatedAt === BigInt(row.updatedAt) && pricedInput(roster) === row.input
        ? [[row.rosterId, { ...row, updatedAt: BigInt(row.updatedAt) }] as const]
        : []
    }),
  )
  if (!kept.size) return
  await tx.sql
    .insert(rosterPrices)
    .values([...kept.values()])
    .onConflictDoUpdate({
      target: rosterPrices.rosterId,
      set: {
        userId: sql`excluded.user_id`,
        updatedAt: sql`excluded.updated_at`,
        catalogueId: sql`excluded.catalogue_id`,
        input: sql`excluded.input`,
        revision: sql`excluded.revision`,
        points: sql`excluded.points`,
        problem: sql`excluded.problem`,
      },
    })
})

/** Deletes each stored price whose roster is gone, as a release without this table's cleanup leaves when it deletes one. */
export const deleteOrphanRosterPrices = procedure({}, async (tx) => {
  const gone = await tx.sql
    .delete(rosterPrices)
    .where(notExists(tx.sql.select({ id: rosters.id }).from(rosters).where(eq(rosters.id, rosterPrices.rosterId))))
    .returning({ id: rosterPrices.rosterId })
  return gone.length
})

/**
 * Up to `limit` rosters after `after` by ID, public ones or every other, with no stored price at their version, or one
 * priced on a catalogue whose revision in `revisions` has moved since or that `revisions` no longer names, as when its
 * book folded into another rules version, for the background repricing to price.
 */
export const unpricedRosters = readProcedure({ query: t.string() }, async (tx, input) => {
  const { revisions, publicOnly, after, limit } = decodePayload(unpricedRostersSchema, input.query, 'Invalid roster query')
  const current = sql`(${JSON.stringify(revisions)}::jsonb ->> ${rosterPrices.catalogueId})`
  const found = await tx.sql
    .select({ id: rosters.id })
    .from(rosters)
    .leftJoin(rosterPrices, and(eq(rosterPrices.rosterId, rosters.id), eq(rosterPrices.updatedAt, rosters.updatedAt)))
    .where(
      and(
        or(isNull(rosterPrices.rosterId), isNull(current), ne(rosterPrices.revision, current)),
        publicOnly ? eq(rosters.visibility, 'public') : ne(rosters.visibility, 'public'),
        gt(rosters.id, after),
      ),
    )
    .orderBy(rosters.id)
    .limit(limit)
  const ids = found.map((row) => row.id)
  return { rows: await rostersInOrder(tx, ids), next: ids.length === limit ? ids.at(-1)! : null }
})

export function rosterSummary(row: Omit<StoredRoster, 'picks' | 'prep' | 'tags'>) {
  return {
    id: row.id,
    name: row.name,
    automaticName: row.automaticName,
    catalogueId: row.catalogueId,
    detachmentId: row.detachmentId,
    disposition: row.disposition,
    limit: row.limit,
    pointsBudget: row.pointsBudget,
    waivedRules: row.waivedRules,
    optionalRules: row.optionalRules,
    borrowedDetachmentId: row.borrowedDetachmentId,
    baseRosterId: row.baseRosterId,
    locked: row.locked,
    archived: row.archived,
    sharingDeclined: row.sharingDeclined,
    visibility: row.visibility,
    source: row.source,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    unitCount: row.unitCount,
  }
}

export const rosterSummariesByUser = readProcedure({ userId: t.string() }, async (tx, { userId }) => {
  if (!validId(userId)) throw new SenderError('Invalid roster query')
  const rows = await tx.db.rosterHeaders.userId.filter(userId)
  if (rows.length > 1_000) throw new SenderError('Roster list exceeds the supported limit')
  rows.sort((left, right) => (right.createdAt > left.createdAt ? 1 : right.createdAt < left.createdAt ? -1 : 0))
  return rows.map(rosterSummary)
})

export const rosterGroupByUser = readProcedure({ userId: t.string(), baseRosterId: t.string() }, async (tx, { userId, baseRosterId }) => {
  if (!validId(userId) || !validId(baseRosterId)) throw new SenderError('Invalid roster query')
  // Only the group's own rows, without their units, as this answers beside every roster its owner opens.
  const inGroup = or(eq(rosters.baseRosterId, baseRosterId), and(eq(rosters.id, baseRosterId), isNull(rosters.baseRosterId)))
  const rows = await tx.sql
    .select({ id: rosters.id, name: rosters.name, automaticName: rosters.automaticName, createdAt: rosters.createdAt })
    .from(rosters)
    .where(and(eq(rosters.userId, userId), inGroup))
  if (rows.length > 1_000) throw new SenderError('Roster list exceeds the supported limit')
  return orderVariantGroup(rows, baseRosterId).map(({ id, name, automaticName }) => ({ id, name, automaticName }))
})

export const rostersByIds = readProcedure({ userId: t.string(), ids: t.array(t.string()) }, async (tx, { userId, ids }) => {
  if (
    !validId(userId) ||
    !ids.length ||
    ids.length > ROSTER_LIBRARY_BATCH_SIZE ||
    new Set(ids).size !== ids.length ||
    ids.some((id) => !validId(id))
  )
    throw new SenderError('Invalid roster query')
  return (await rostersInOrder(tx, ids)).filter((row) => row.userId === userId)
})

export const homeRostersByUser = readProcedure({ userId: t.string() }, async (tx, { userId }) => {
  if (!validId(userId)) throw new SenderError('Invalid roster query')
  const headers = await tx.db.rosterHeaders.userId.filter(userId)
  if (headers.length > 1_000) throw new SenderError('Roster list exceeds the supported limit')
  const listed = headers
    .filter((row) => !row.archived)
    .sort(
      (left, right) =>
        (left.updatedAt !== right.updatedAt ? (left.updatedAt > right.updatedAt ? -1 : 1) : 0) ||
        left.name.localeCompare(right.name) ||
        left.id.localeCompare(right.id),
    )
  return {
    count: listed.length,
    rows: await rostersInOrder(
      tx,
      listed.slice(0, 5).map((row) => row.id),
    ),
  }
})

export type StoredRoster = RowOf<typeof schema.rosters>

export async function ownedRoster(ctx: Context, id: string, userId: string) {
  const roster = await ctx.db.rosters.id.find(id)
  return roster?.userId === userId ? roster : null
}

/** Always past the stored version, so every device sees an edit even when clocks disagree. */
export function nextVersion(current: StoredRoster | null, now: bigint) {
  return current && current.updatedAt >= now ? current.updatedAt + 1n : now
}

/** Every reader's deployment plans for a roster, which place nothing once it is gone. */
export async function deleteRosterPlans(ctx: Context, rosterId: string) {
  for (const plan of await ctx.db.deploymentPlans.rosterId.filter(rosterId)) await touchProduct(ctx, plan.userId, 'deployment-plans')
  await ctx.db.deploymentPlans.rosterId.delete(rosterId)
}

export async function deleteRosterRow(ctx: Context, roster: StoredRoster) {
  await endLoans(ctx, roster.id)
  await ctx.db.rosterPointsMarks.rosterId.delete(roster.id)
  await ctx.db.rosterConversions.rosterId.delete(roster.id)
  await ctx.db.armySummaries.key.delete(roster.id)
  await deleteRosterPlans(ctx, roster.id)
  await ctx.db.rosters.id.delete(roster.id)
  // After the roster, so a price write that read it for share has committed (`storeRosterPrices`).
  await ctx.db.rosterPrices.rosterId.delete(roster.id)
  await touchProduct(ctx, roster.userId, 'rosters', 'onboarding')
  if (roster.visibility !== 'private') await touchPublic(ctx, 'rosters')
  touchAdmin(ctx)
}

export async function updateOwnedRoster(
  ctx: Context,
  id: string,
  userId: string,
  now: bigint,
  patch: Partial<Pick<StoredRoster, 'visibility' | 'locked' | 'archived'>>,
) {
  const current = await ownedRoster(ctx, id, userId)
  if (!current) return false
  const next = { ...current, ...patch, updatedAt: nextVersion(current, now) }
  await ctx.db.rosters.id.update(next)
  if (next.visibility !== 'public') await ctx.db.armySummaries.key.delete(id)
  await touchProduct(ctx, userId, 'rosters')
  if (current.visibility !== 'private' || next.visibility !== 'private') await touchPublic(ctx, 'rosters')
  return true
}

/** A save that does not state a budget keeps the stored one where its battle size still allows it. */
export function savedPointsBudget(current: StoredRoster | null, input: ReturnType<typeof parseRoster>) {
  if (input.pointsBudget !== undefined) return input.pointsBudget
  const stored = current?.pointsBudget ?? null
  return pointsBudgetError(input.limit, stored) ? null : customPointsBudget(input.limit, stored)
}

export function lockedEdit(current: StoredRoster | null, input: ReturnType<typeof parseRoster>) {
  return current?.locked
    ? lockedRosterRefusal(
        { ...storedRosterContent(migrateStoredRoster(current)), locked: current.locked },
        storedRosterContent({ ...input, pointsBudget: savedPointsBudget(current, input) }),
      )
    : null
}

/**
 * The group a new variant joins, so variants of variants stay one flat group. A group outlives
 * its deleted base, so a device may still name it by the id its remaining members store.
 */
export async function variantGroupOf(tx: Context, userId: string, baseRosterId: string) {
  const base = await tx.db.rosters.id.find(baseRosterId)
  if (base) return base.userId === userId ? (base.baseRosterId ?? base.id) : null
  return (await tx.db.rosters.userId.filter(userId)).some((row) => row.baseRosterId === baseRosterId) ? baseRosterId : null
}

/**
 * A save from an app that can't read Combat Patrols, which shows one as a list with a single unavailable unit and no
 * points: removing that unit, changing the setup or adding units there would destroy the list, so only the name and what
 * else says nothing of the force are taken.
 */
const withStoredPatrol = (current: StoredRoster, input: ReturnType<typeof parseRoster>) => ({
  ...input,
  catalogueId: current.catalogueId,
  detachmentId: current.detachmentId ?? '[]',
  disposition: current.disposition ?? null,
  borrowedDetachmentId: current.borrowedDetachmentId ?? null,
  limit: current.limit,
  pointsBudget: null,
  picks: current.picks,
  picksMoved: false,
  waivedRules: current.waivedRules,
  optionalRules: current.optionalRules,
  automaticName: input.automaticName && current.automaticName === true,
  name: input.automaticName ? current.name : input.name,
})

/**
 * A save of a stored roster with each pick's record as the roster stores it in this transaction (`picksHoldingRecords`),
 * so a record the capture wrote after the server read the roster is kept, and a locked list saved unchanged still is.
 * A save from a client that can't read customisations keeps each unit's stored one (`picksKeepingCustom`), and one from a
 * client that can't read the abilities they take away keeps those (`picksKeepingRemoved`), both checked before the lock,
 * so it neither drops one nor reads as an edit of a locked list.
 */
function withStoredRecords(current: StoredRoster | null, input: ReturnType<typeof parseRoster>) {
  if (!current) return input
  if (!input.combatPatrols && isPatrolList({ detachmentIds: detachmentIds(current.detachmentId) })) return withStoredPatrol(current, input)
  const picks = picksHoldingRecords(input.picks, current.picks)
  if (!input.customUnits) return { ...input, picks: picksKeepingCustom(picks, current.picks, input.catalogueId) }
  return { ...input, picks: input.removedAbilities ? picks : picksKeepingRemoved(picks, current.picks, input.catalogueId) }
}

export async function saveRosterIn(tx: Context, sent: ReturnType<typeof parseRoster>) {
  const current = await tx.db.rosters.id.find(sent.id)
  if (current?.userId !== undefined && current.userId !== sent.userId) return 'forbidden'
  const input = withStoredRecords(current, sent)
  if (lockedEdit(current, input)) return 'locked'
  // A moved choice can add to a spread past what the reader takes. Checked here rather than in the parser, so a sync's
  // delete or replay of the same list still goes through.
  if (input.picksMoved && (input.picks.length > 1_000_000 || !picksSchema.safeParse(JSON.parse(input.picks)).success))
    throw new SenderError('Invalid roster')
  // Records a capture stored after the parser checked the sent picks can still take them past its limit.
  if (input.picks !== sent.picks && input.picks.length > 1_000_000) throw new SenderError('Invalid roster')
  const now = BigInt(input.now)
  const fields = {
    name: input.name,
    automaticName: input.automaticName,
    catalogueId: input.catalogueId,
    detachmentId: input.detachmentId ?? undefined,
    disposition: input.disposition ?? undefined,
    limit: input.limit,
    pointsBudget: savedPointsBudget(current, input) ?? undefined,
    picks: input.picks,
    prep: (await adoptRosterReminders(tx, input.userId, input.prep, now, 'save')) ?? undefined,
    tags: input.tags,
    waivedRules: input.waivedRules,
    optionalRules: input.optionalRules,
    borrowedDetachmentId: input.borrowedDetachmentId ?? undefined,
    visibility: input.visibility,
    source: input.source,
    printedDefaults: input.printedDefaults,
    updatedAt: nextVersion(current, now),
  }
  if (current) {
    await tx.db.rosters.id.update({ ...current, ...fields })
    if (input.visibility !== 'public') await tx.db.armySummaries.key.delete(input.id)
    await touchProduct(tx, input.userId, 'rosters', 'onboarding')
    await touchBorrowers(tx, input.id)
    if (current.visibility !== 'private' || input.visibility !== 'private') await touchPublic(tx, 'rosters')
    return 'updated'
  }
  const baseRosterId = input.baseRosterId ? await variantGroupOf(tx, input.userId, input.baseRosterId) : undefined
  if (baseRosterId === null) return 'forbidden'
  await tx.db.rosters.insert({
    id: input.id,
    userId: input.userId,
    createdAt: BigInt(input.now),
    baseRosterId,
    // Where a copy came from, recorded once; readers resolve it through their own access.
    copiedFromRosterId: input.copiedFromRosterId ?? undefined,
    locked: false,
    archived: false,
    sharingDeclined: undefined,
    ...fields,
  })
  await touchProduct(tx, input.userId, 'rosters', 'onboarding')
  if (input.visibility !== 'private') await touchPublic(tx, 'rosters')
  touchAdmin(tx)
  return 'inserted'
}

export const saveRoster = procedure({ payload: t.string() }, async (tx, { payload }) => {
  if (payload.length > 1_200_000) throw new SenderError('Roster is too large')
  const input = parseRoster(payload)
  // In the save's own transaction, so an edit the player makes after the read a save was written against is never
  // overwritten by it. A roster not saved yet, or another player's, falls through to `saveRosterIn`.
  if (input.expectedUpdatedAt !== undefined) {
    const current = await tx.db.rosters.id.find(input.id)
    if (current?.userId === input.userId && safeNumber(current.updatedAt) !== input.expectedUpdatedAt) return 'stale'
  }
  return saveRosterIn(tx, input)
})

export const syncRoster = procedure({ payload: t.string() }, async (tx, { payload }) => {
  if (payload.length > 1_250_000) throw new SenderError('Roster is too large')
  const parsed = decodePayload(
    z.object({
      row: z.string().max(1_200_000),
      operationId: z.uuid(),
      fingerprint: z.string().length(64),
      expectedVersion: z.number().int().nonnegative().nullable(),
      deleted: z.boolean(),
    }),
    payload,
    'Invalid roster',
  )
  const input = parseRoster(parsed.row)
  const current = await tx.db.rosters.id.find(input.id)
  const receipt = await tx.db.rosterSync.id.find(input.id)
  if ((current && current.userId !== input.userId) || (receipt && receipt.userId !== input.userId))
    return { outcome: 'refused', cause: 'not-owned', message: 'You do not own this roster.' }
  if (receipt?.operationId === parsed.operationId) {
    if (receipt.fingerprint !== parsed.fingerprint) throw new SenderError('Operation ID reused for a different edit')
    return { outcome: 'applied', version: safeNumber(receipt.version), deleted: receipt.deleted, lifecycle: null }
  }
  const refusal = parsed.deleted ? null : lockedEdit(current, withStoredRecords(current, input))
  if (refusal) return { outcome: 'refused', cause: 'locked', message: refusal }
  if ((current ? safeNumber(current.updatedAt) : null) !== parsed.expectedVersion || (!current && receipt))
    return current
      ? {
          outcome: 'conflict',
          cause: parsed.expectedVersion === null ? 'exists' : 'stale',
          message: 'This roster changed on another device.',
        }
      : { outcome: 'conflict', cause: 'deleted', message: 'This roster was deleted on another device.' }
  let lifecycle: 'created' | 'deleted' | null = null
  if (parsed.deleted) {
    if (current) {
      await deleteRosterRow(tx, current)
      lifecycle = 'deleted'
    }
  } else {
    const saved = await saveRosterIn(tx, input)
    if (saved === 'forbidden') return { outcome: 'refused', cause: 'not-owned', message: 'You do not own this roster.' }
    if (saved === 'inserted') lifecycle = 'created'
  }
  const version = parsed.deleted ? BigInt(input.now) : (await tx.db.rosters.id.find(input.id))!.updatedAt
  const next = {
    id: input.id,
    userId: input.userId,
    operationId: parsed.operationId,
    fingerprint: parsed.fingerprint,
    version,
    deleted: parsed.deleted,
  }
  if (receipt) await tx.db.rosterSync.id.update(next)
  else await tx.db.rosterSync.insert(next)
  return { outcome: 'applied', version: safeNumber(version), deleted: parsed.deleted, lifecycle }
})

export const setRosterVisibility = procedure(
  { id: t.string(), userId: t.string(), visibility: t.string(), now: t.u64() },
  async (tx, { id, userId, visibility, now }) => {
    if (!(ROSTER_VISIBILITIES as readonly string[]).includes(visibility)) throw new SenderError('Invalid roster visibility')
    return updateOwnedRoster(tx, id, userId, now, { visibility })
  },
)

export const setRosterLocked = procedure(
  { id: t.string(), userId: t.string(), locked: t.bool(), now: t.u64() },
  (tx, { id, userId, locked, now }) => updateOwnedRoster(tx, id, userId, now, { locked }),
)

export const setRosterArchived = procedure(
  { id: t.string(), userId: t.string(), archived: t.bool(), now: t.u64() },
  (tx, { id, userId, archived, now }) => updateOwnedRoster(tx, id, userId, now, { archived }),
)

/** Records the owner's No thanks to making a roster public; it is not an edit, so the roster keeps its version. */
export const declineRosterSharing = procedure({ id: t.string(), userId: t.string() }, async (tx, { id, userId }) => {
  const current = await ownedRoster(tx, id, userId)
  if (!current) return false
  if (!current.sharingDeclined) {
    await tx.db.rosters.id.update({ ...current, sharingDeclined: true })
    await touchProduct(tx, userId, 'rosters')
  }
  return true
})

/**
 * Stores the frozen translations the server serves a roster saved before them as its picks' own `vs`, before a write
 * moves its version past them: the same loadout, so not an edit, and the roster keeps its version and its lock. Nothing
 * changes when the roster moved on since the server read it, a migration's rewrite of its picks included, which keeps
 * the version.
 */
export const keepRosterTranslations = procedure(
  { id: t.string(), userId: t.string(), picks: t.string(), read: t.string(), updatedAt: t.u64() },
  async (tx, { id, userId, picks, read, updatedAt }) => {
    if (picks.length > 1_000_000) throw new SenderError('Roster is too large')
    const current = await ownedRoster(tx, id, userId)
    if (!current || current.updatedAt !== updatedAt || current.picks !== read) return false
    await tx.db.rosters.id.update({ ...current, picks })
    // The picks priced differently at the same version, so the summary priced at it no longer holds.
    await tx.db.armySummaries.key.delete(id)
    await tx.db.rosterPrices.rosterId.delete(id)
    await touchProduct(tx, userId, 'rosters')
    // A public list may now spend its points in range, so shared Discover answers that left it out must go.
    if (current.visibility === 'public') await touchPublic(tx, 'rosters')
    return true
  },
)

/**
 * Takes a roster out of its variant group so it stands on its own. A base that leaves hands the group to its oldest
 * remaining member, which every other variant then points at, since the group is keyed by the base's id.
 */
export const splitRosterVariant = procedure({ id: t.string(), userId: t.string(), now: t.u64() }, async (tx, { id, userId, now }) => {
  const roster = await ownedRoster(tx, id, userId)
  if (!roster) return false
  const group = roster.baseRosterId ?? roster.id
  const others = orderVariantGroup(
    (await tx.db.rosters.userId.filter(userId)).filter((row) => row.id !== id && (row.baseRosterId ?? row.id) === group),
    group,
  )
  if (!others.length) return true
  const moved = roster.baseRosterId ? [] : others.map((row, at) => ({ ...row, baseRosterId: at ? others[0]!.id : undefined }))
  for (const row of [...moved, { ...roster, baseRosterId: undefined }])
    await tx.db.rosters.id.update({ ...row, updatedAt: nextVersion((await tx.db.rosters.id.find(row.id)) ?? null, now) })
  await keepVariantsTagged(tx, userId, group, roster.baseRosterId ? [id] : [others[0]!.id], now)
  await touchProduct(tx, userId, 'rosters')
  if ([roster, ...others].some((row) => row.visibility !== 'private')) await touchPublic(tx, 'rosters')
  return true
})

/**
 * Applies one library action to every roster in the batch, or to none when one is not the player's. Each roster goes
 * through the same write as its single action; the answer is each roster's new version.
 */
export const changeRosters = procedure(
  { ids: t.array(t.string()), userId: t.string(), action: t.string(), now: t.u64() },
  async (tx, { ids, userId, action, now }) => {
    const known = ROSTER_BATCH_ACTIONS.find((candidate) => candidate === action)
    if (!known || !ids.length || ids.length > ROSTER_BATCH_MAX || new Set(ids).size !== ids.length || !ids.every(validId))
      throw new SenderError('Invalid roster batch')
    const owned: StoredRoster[] = []
    for (const id of ids) {
      const roster = await ownedRoster(tx, id, userId)
      if (roster) owned.push(roster)
    }
    if (owned.length !== ids.length) return null
    const changed: { id: string; updatedAt: bigint }[] = []
    for (const roster of owned) {
      if (known === 'delete') {
        await deleteRosterRow(tx, roster)
        changed.push({ id: roster.id, updatedAt: nextVersion(roster, now) })
        continue
      }
      await updateOwnedRoster(tx, roster.id, userId, now, ROSTER_BATCH_CHANGES[known])
      changed.push({ id: roster.id, updatedAt: (await tx.db.rosters.id.find(roster.id))!.updatedAt })
    }
    return changed
  },
)

export const deleteRoster = procedure({ id: t.string(), userId: t.string() }, async (ctx, { id, userId }) => {
  const current = await ownedRoster(ctx, id, userId)
  if (current) await deleteRosterRow(ctx, current)
})

export const lendRoster = procedure(
  { rosterId: t.string(), ownerId: t.string(), borrowerId: t.string(), now: t.u64() },
  async (tx, { rosterId, ownerId, borrowerId, now }) => {
    if (!(await ownedRoster(tx, rosterId, ownerId))) return 'forbidden'
    if (!validId(borrowerId) || borrowerId === ownerId) return 'not-friends'
    if ((await friendshipBetween(tx, ownerId, borrowerId))?.acceptedAt === undefined) return 'not-friends'
    const key = JSON.stringify([rosterId, borrowerId])
    if (await tx.db.rosterLoans.key.find(key)) return 'lent'
    if ((await tx.db.rosterLoans.rosterId.filter(rosterId)).length >= ROSTER_LOANS_PER_ROSTER) return 'too-many'
    await tx.db.rosterLoans.insert({ key, rosterId, ownerId, borrowerId, lentAt: now })
    await touchProduct(tx, ownerId, 'rosters')
    await touchProduct(tx, borrowerId, 'rosters')
    return 'lent'
  },
)

/** The owner revokes a loan, or the borrower hands it back. */
export const endRosterLoan = procedure(
  { rosterId: t.string(), userId: t.string(), borrowerId: t.string() },
  async (tx, { rosterId, userId, borrowerId }) => {
    const loan = await tx.db.rosterLoans.key.find(JSON.stringify([rosterId, borrowerId]))
    if (!loan || (userId !== loan.ownerId && userId !== loan.borrowerId)) return false
    await endLoan(tx, loan)
    return true
  },
)

export const rosterLoansByRoster = readProcedure({ rosterId: t.string(), ownerId: t.string() }, async (tx, input) => {
  if (!(await ownedRoster(tx, input.rosterId, input.ownerId))) return []
  const loans: { borrowerId: string; lentAt: number }[] = []
  for (const loan of await tx.db.rosterLoans.rosterId.filter(input.rosterId))
    if (await activeLoan(tx, loan.rosterId, loan.borrowerId)) loans.push({ borrowerId: loan.borrowerId, lentAt: safeNumber(loan.lentAt) })
  return loans
})

/** A roster its owner may field, or a friend may field through an active loan. */
export const usableRoster = readProcedure({ id: t.string(), userId: t.string() }, async (tx, { id, userId }) => {
  const row = await tx.db.rosters.id.find(id)
  if (!row || !userId) return null
  if (row.userId === userId) return { roster: row, lentBy: null }
  return (await activeLoan(tx, id, userId)) ? { roster: row, lentBy: row.userId } : null
})

export const rostersLentTo = readProcedure({ userId: t.string() }, async (tx, { userId }) => {
  if (!validId(userId)) throw new SenderError('Invalid roster query')
  const loans = await tx.db.rosterLoans.borrowerId.filter(userId)
  if (loans.length > 1_000) throw new SenderError('Roster list exceeds the supported limit')
  const lent = []
  for (const loan of loans) {
    if (!(await activeLoan(tx, loan.rosterId, userId))) continue
    const row = await tx.db.rosters.id.find(loan.rosterId)
    if (row) lent.push({ ...rosterSummary(row), ownerId: row.userId, lentAt: safeNumber(loan.lentAt), picks: row.picks })
  }
  return lent.sort((left, right) => right.lentAt - left.lentAt || left.id.localeCompare(right.id))
})

export const collectionByUser = procedure({ userId: t.string() }, async (tx, { userId }) => {
  await moveHeartsToFavourites(tx, userId)
  const rows = await tx.db.collection.userId.filter(userId)
  const photoField = await collectionPhotoFields(tx, rows)
  return rows.map(({ key, userId: ownerId, entryId, at, models, built, painted, countsAs }) => ({
    userId: ownerId,
    entryId,
    at,
    models,
    built: built ?? 0,
    painted: painted ?? 0,
    countsAs: countsAs ?? [],
    ...photoField({ key, entryId }),
  }))
})

export const collectionWishesByUser = readProcedure({ userId: t.string() }, async (tx, { userId }) => {
  return await collectionWishes(tx, userId)
})

export async function collectionWishes(ctx: Context, userId: string) {
  return (await ctx.db.collectionWishes.userId.filter(userId)).map(({ entryId, wanted }) => ({ entryId, wanted }))
}

export const collectionProfile = procedure({ userId: t.string(), viewerId: t.option(t.string()) }, async (tx, { userId, viewerId }) => {
  await moveHeartsToFavourites(tx, userId)
  const rows = await tx.db.collection.userId.filter(userId)
  if (rows.length > MAX_COLLECTION_DATASHEETS) throw new SenderError('Collection exceeds the supported limit')
  const photoField = await collectionPhotoFields(tx, rows, viewerId === userId)
  const entries = rows.map((row) => ({
    entryId: row.entryId,
    models: row.models,
    built: row.built ?? 0,
    painted: row.painted ?? 0,
    ...photoField(row),
  }))
  return { entries, wishes: await collectionWishes(tx, userId) }
})

export async function touchCollection(ctx: Context, userId: string) {
  await touchProduct(ctx, userId, 'collection')
  await touchPublic(ctx, 'collection')
}

export const addToCollection = procedure({ userId: t.string(), entryId: t.string(), at: t.u64() }, async (ctx, input) => {
  await addToCollectionIn(ctx, [input.userId, input.entryId, input.at])
})

export const removeFromCollection = procedure({ userId: t.string(), entryId: t.string() }, async (ctx, input) => {
  await removeFromCollectionIn(ctx, [input.userId, input.entryId])
})

export const setCollectionModels = procedure(
  { userId: t.string(), entryId: t.string(), models: t.u32(), at: t.u64() },
  async (ctx, input) => {
    await setCollectionModelsIn(ctx, [input.userId, input.entryId, input.models, input.at])
  },
)

export const setCollectionProgress = procedure(
  { userId: t.string(), entryId: t.string(), built: t.u32(), painted: t.u32() },
  async (ctx, input) => {
    await setCollectionProgressIn(ctx, [input.userId, input.entryId, input.built, input.painted])
  },
)

export const setCollectionCountsAs = procedure(
  { userId: t.string(), entryId: t.string(), countsAs: t.array(t.string()) },
  async (ctx, input) => {
    await setCollectionCountsAsIn(ctx, [input.userId, input.entryId, input.countsAs])
  },
)

export const setCollectionWanted = procedure(
  { userId: t.string(), entryId: t.string(), wanted: t.u32(), at: t.u64() },
  async (ctx, input) => {
    await setCollectionWantedIn(ctx, [input.userId, input.entryId, input.wanted, input.at])
  },
)

export const moveCollectionWishes = procedure(
  { userId: t.string(), entryId: t.string(), models: t.u32(), at: t.u64() },
  async (ctx, input) => {
    await moveCollectionWishesIn(ctx, [input.userId, input.entryId, input.models, input.at])
  },
)

export const countsAsId = z.string().min(1).max(64)
export const importedCollectionRow = z.object({
  entryId: countsAsId,
  models: z.number().int().min(0).max(MAX_COLLECTION_MODELS),
  built: z.number().int().min(0).max(MAX_COLLECTION_MODELS),
  painted: z.number().int().min(0).max(MAX_COLLECTION_MODELS),
  wanted: z.number().int().min(0).max(MAX_COLLECTION_MODELS),
  countsAs: z.array(countsAsId).max(MAX_COUNTS_AS).optional(),
})

/** Adds what each row lists; saved counts change only when `replace` is set, and nothing is removed. */
export const importCollection = procedure({ userId: t.string(), rows: t.string(), replace: t.bool(), at: t.u64() }, async (tx, input) => {
  if (!validId(input.userId)) throw new SenderError('Invalid user ID')
  const rows = decodePayload(z.array(importedCollectionRow).max(MAX_COLLECTION_DATASHEETS), input.rows, 'Invalid collection import')
  if (new Set(rows.map((row) => row.entryId)).size !== rows.length) throw new SenderError('Each datasheet can appear once')
  await moveHeartsToFavourites(tx, input.userId)
  let owned = (await tx.db.collection.userId.filter(input.userId)).length
  const result = { added: 0, replaced: 0, kept: 0 }
  for (const row of rows) {
    const key = JSON.stringify([input.userId, row.entryId])
    if (row.models) {
      const current = await tx.db.collection.key.find(key)
      const progress = boundedProgress(row.models, row)
      const links = countsAsList(row.entryId, row.countsAs ?? [])
      const countsAs = links.length ? links : undefined
      if (!current) {
        if (++owned > MAX_COLLECTION_DATASHEETS) throw new SenderError(`A collection holds up to ${MAX_COLLECTION_DATASHEETS} datasheets`)
        await tx.db.collection.insert({
          key,
          userId: input.userId,
          entryId: row.entryId,
          at: input.at,
          models: row.models,
          ...progress,
          countsAs,
        })
        result.added++
      } else {
        const relinked = links.length > 0 && JSON.stringify(links) !== JSON.stringify(current.countsAs ?? [])
        if (
          current.models !== row.models ||
          (current.built ?? 0) !== progress.built ||
          (current.painted ?? 0) !== progress.painted ||
          (relinked && current.countsAs?.length)
        ) {
          if (input.replace) {
            await tx.db.collection.key.update({ ...current, models: row.models, ...progress, countsAs: countsAs ?? current.countsAs })
            result.replaced++
          } else result.kept++
        } else if (relinked) {
          await tx.db.collection.key.update({ ...current, countsAs })
          result.added++
        }
      }
    }
    if (row.wanted) {
      const current = await tx.db.collectionWishes.key.find(key)
      if (!current) {
        await tx.db.collectionWishes.insert({ key, userId: input.userId, entryId: row.entryId, wanted: row.wanted, at: input.at })
        result.added++
      } else if (current.wanted !== row.wanted) {
        if (input.replace) {
          await tx.db.collectionWishes.key.update({ ...current, wanted: row.wanted })
          result.replaced++
        } else result.kept++
      }
    }
  }
  if (result.added || result.replaced) await touchCollection(tx, input.userId)
  return result
})

export const setCollectionPhoto = procedure({ userId: t.string(), entryId: t.string(), photoId: t.string(), at: t.u64() }, (ctx, input) =>
  addCollectionPhoto(ctx, { ...input, shows: input.entryId }),
)

/** A photo kept with one collection row but filed under a datasheet its models also count as, so that datasheet's gallery shows it. */
export const setCollectionPhotoAs = procedure(
  { userId: t.string(), entryId: t.string(), shows: t.string(), photoId: t.string(), at: t.u64() },
  (ctx, input) => addCollectionPhoto(ctx, input),
)

export async function addCollectionPhoto(
  ctx: Context,
  input: { userId: string; entryId: string; shows: string; photoId: string; at: bigint },
) {
  const { userId, entryId, shows, photoId } = z
    .object({ userId: idInput, entryId: z.string().min(1).max(2_000_000), shows: z.string().min(1).max(64), photoId: z.uuid() })
    .parse(input)
  const key = JSON.stringify([userId, entryId])
  if (shows !== entryId && !(await ctx.db.collection.key.find(key))?.countsAs?.includes(shows))
    throw new SenderError('Choose a datasheet these models can also be')
  await addToCollectionIn(ctx, [userId, entryId, input.at])
  if ((await ctx.db.collectionPhotos.row.filter(key)).length >= MAX_DATASHEET_PHOTOS)
    throw new SenderError(`You can add up to ${MAX_DATASHEET_PHOTOS} photos of a datasheet`)
  await ctx.db.collectionPhotos.insert({ photoId, key, userId, entryId: shows, at: input.at, likes: 0, review: undefined })
  await touchCollection(ctx, userId)
  touchAdmin(ctx)
}

/** The owner's removal of one of their photos; another player's photo is left alone. */
export const removeCollectionPhoto = procedure({ userId: t.string(), photoId: t.string() }, async (ctx, { userId, photoId }) => {
  const photo = await ctx.db.collectionPhotos.photoId.find(photoId)
  if (photo?.userId !== userId) return
  await dropCollectionPhoto(ctx, photo)
  await touchCollection(ctx, userId)
})

/** The photo's owner while it may be shown to `viewerId`. */
export const collectionPhoto = readProcedure({ photoId: t.string(), viewerId: t.option(t.string()) }, async (tx, { photoId, viewerId }) => {
  const row = await tx.db.collectionPhotos.photoId.find(photoId)
  return row && photoShown(row, viewerId) ? { userId: row.userId, entryId: row.entryId } : null
})

/** The photo's owner whatever its visibility, for an administrator reviewing it. */
export const collectionPhotoForAdmin = readProcedure({ photoId: t.string() }, async (tx, { photoId }) => {
  const row = await tx.db.collectionPhotos.photoId.find(photoId)
  return row ? { userId: row.userId, entryId: row.entryId } : null
})

/** Always shown to its owner; to anyone else while no report holds it. */
export function photoShown(row: { userId: string; review?: string }, viewerId: string | undefined) {
  return row.userId === viewerId || row.review !== 'held'
}

/** The photos of a datasheet its viewer may see, in gallery order. */
export const datasheetPhotos = readProcedure(
  { entryId: t.string(), viewerId: t.option(t.string()), limit: t.u32() },
  async (tx, { entryId, viewerId, limit }) => {
    const visible = (await tx.db.collectionPhotos.entryId.filter(entryId)).filter((row) => photoShown(row, viewerId))
    const photos = []
    for (const { photoId, userId, at, likes } of rankCollectionPhotos(visible.map((row) => ({ ...row, likes: row.likes ?? 0 }))).slice(
      0,
      Math.min(limit, 100),
    ))
      photos.push({
        photoId,
        userId,
        at,
        likes,
        liked: viewerId !== undefined && Boolean(await tx.db.collectionPhotoLikes.key.find(JSON.stringify([photoId, viewerId]))),
      })
    return photos
  },
)

/** A reader's like of a photo they may see; liking twice, or taking back a like never given, changes nothing. */
export const setCollectionPhotoLike = procedure(
  { userId: t.string(), photoId: t.string(), liked: t.bool(), at: t.u64() },
  async (ctx, { userId, photoId, liked, at }) => {
    const photo = await ctx.db.collectionPhotos.photoId.find(photoId)
    if (!photo || !photoShown(photo, userId)) throw new SenderError('That photo is no longer shown')
    if (photo.userId === userId) throw new SenderError('You cannot like your own photo')
    await setLike(ctx, photoId, userId, liked, at)
  },
)

/** A reader's report, which holds the photo for review; a photo an administrator kept stays shown and is flagged for another look. */
export const reportCollectionPhoto = procedure({ userId: t.string(), photoId: t.string() }, async (ctx, { userId, photoId }) => {
  const photo = await ctx.db.collectionPhotos.photoId.find(photoId)
  if (!photo || !photoShown(photo, userId)) throw new SenderError('That photo is no longer shown')
  if (photo.userId === userId) throw new SenderError('You cannot report your own photo')
  if (photo.review === 'kept') {
    await ctx.db.collectionPhotos.photoId.update({ ...photo, review: 'flagged' })
    touchAdmin(ctx)
    return
  }
  if (photo.review) return
  await ctx.db.collectionPhotos.photoId.update({ ...photo, review: 'held' })
  await touchCollection(ctx, photo.userId)
  touchAdmin(ctx)
})

/** An administrator's decision to show a reported photo, after which a report only flags it. */
export const keepCollectionPhoto = procedure({ photoId: t.string() }, async (ctx, { photoId }) => {
  const photo = await ctx.db.collectionPhotos.photoId.find(photoId)
  if (!photo || photo.review === 'kept') return
  await ctx.db.collectionPhotos.photoId.update({ ...photo, review: 'kept' })
  await touchCollection(ctx, photo.userId)
  touchAdmin(ctx)
})

/** Reported photos awaiting an administrator's decision, oldest first, and whether each is still shown. */
export const heldCollectionPhotos = readProcedure({ limit: t.u32() }, async (tx, { limit }) => {
  const held = []
  for (const row of await tx.db.collectionPhotos.iter()) if (awaitsReview(row)) held.push(row)
  return held
    .sort((left, right) => Number(left.at - right.at) || left.photoId.localeCompare(right.photoId))
    .slice(0, Math.min(limit, 100))
    .map(({ photoId, userId, entryId, at, review }) => ({ photoId, userId, entryId, at, shown: review === 'flagged' }))
})

export const adminCollectionPhotosQuery = z.strictObject({
  before: pageCursorInput,
  limit: z.number().int().min(1).max(100),
})

/** Photos awaiting no review, newest first, a page at a time for administrators, with whether others can see each and its likes. */
export const adminCollectionPhotos = readProcedure({ payload: t.string() }, async (tx, { payload }) => {
  if (payload.length > 1_000) throw new SenderError('Invalid photo list')
  const input = decodePayload(adminCollectionPhotosQuery, payload, 'Invalid photo list')
  const rows = []
  for (const row of await tx.db.collectionPhotos.iter()) {
    if (awaitsReview(row)) continue
    const at = safeNumber(row.at)
    if (input.before && (at > input.before.at || (at === input.before.at && row.photoId >= input.before.id))) continue
    rows.push({ row, at })
  }
  rows.sort((left, right) => right.at - left.at || right.row.photoId.localeCompare(left.row.photoId))
  const photos = rows.slice(0, input.limit).map(({ row, at }) => ({
    photoId: row.photoId,
    userId: row.userId,
    entryId: row.entryId,
    at,
    likes: row.likes ?? 0,
    kept: row.review === 'kept',
  }))
  const last = photos.at(-1)
  return { photos, nextCursor: rows.length > input.limit && last ? { at: last.at, id: last.photoId } : null }
})

export function awaitsReview(row: { review?: string }) {
  return row.review === 'held' || row.review === 'flagged'
}

export async function setLike(ctx: Context, photoId: string, userId: string, liked: boolean, at: bigint) {
  const key = JSON.stringify([photoId, userId])
  if (Boolean(await ctx.db.collectionPhotoLikes.key.find(key)) === liked) return
  if (liked) await ctx.db.collectionPhotoLikes.insert({ key, photoId, userId, at })
  else await ctx.db.collectionPhotoLikes.key.delete(key)
  const photo = await ctx.db.collectionPhotos.photoId.find(photoId)
  if (!photo) return
  await ctx.db.collectionPhotos.photoId.update({ ...photo, likes: Math.max(0, (photo.likes ?? 0) + (liked ? 1 : -1)) })
  await touchCollection(ctx, photo.userId)
  await recheckAchievements(ctx, userId, true)
}

/** An administrator's removal, by the photo a reader reported. */
export const removeCollectionPhotoById = procedure({ photoId: t.string() }, async (ctx, { photoId }) => {
  const photo = await ctx.db.collectionPhotos.photoId.find(photoId)
  if (!photo) return
  await dropCollectionPhoto(ctx, photo)
  await touchCollection(ctx, photo.userId)
})

export const collectionPhotoIds = readProcedure({ after: t.option(t.string()), limit: t.u32() }, async (tx, { after, limit }) => {
  return (await tx.db.collectionPhotos.iter())
    .map((photo) => photo.photoId)
    .filter((photoId) => after === undefined || photoId > after)
    .sort()
    .slice(0, Math.min(limit, 100))
})

export const collectionPhotoDeletions = readProcedure({ limit: t.u32() }, async (tx, { limit }) => {
  const ids: string[] = []
  for (const row of await tx.db.collectionPhotoDeletions.iter()) {
    if (ids.length >= Math.min(limit, 1_000)) break
    ids.push(row.photoId)
  }
  return ids
})

export const queueCollectionPhotoDeletion = procedure({ photoId: t.string() }, async (ctx, { photoId }) => {
  z.uuid().parse(photoId)
  if (!(await ctx.db.collectionPhotos.photoId.find(photoId)) && !(await ctx.db.collectionPhotoDeletions.photoId.find(photoId)))
    await ctx.db.collectionPhotoDeletions.insert({ photoId })
})

export const clearCollectionPhotoDeletions = procedure({ photoIds: t.array(t.string()) }, async (ctx, { photoIds }) => {
  for (const photoId of photoIds.slice(0, 1_000)) await ctx.db.collectionPhotoDeletions.photoId.delete(photoId)
})

/**
 * A collection row's photos, oldest first; absent rather than empty when there are none, because `productJson` writes
 * undefined fields as null. Only the owner sees a held photo.
 */
/** Reads the photos of all these collection rows at once, returning each row's photo fields. */
export async function collectionPhotoFields(ctx: Context, rows: readonly { key: string }[], owner = true) {
  const byRow = new Map<string, RowOf<typeof schema.collectionPhotos>[]>()
  for (const photo of await ctx.db.collectionPhotos.row.filterAny(rows.map((row) => row.key)))
    byRow.set(photo.key, [...(byRow.get(photo.key) ?? []), photo])
  return (row: { key: string; entryId: string }) => {
    const photos = (byRow.get(row.key) ?? [])
      .filter((photo) => owner || photo.review !== 'held')
      .toSorted((left, right) => Number(left.at - right.at) || left.photoId.localeCompare(right.photoId))
    const shows = photos.filter((photo) => photo.entryId !== row.entryId).map((photo) => [photo.photoId, photo.entryId])
    return photos.length
      ? { photoIds: photos.map((photo) => photo.photoId), ...(shows.length ? { photoShows: Object.fromEntries(shows) } : {}) }
      : {}
  }
}

/** Drops a photo and its likes, leaving its id for the web server to delete the stored object. */
export async function dropCollectionPhoto(ctx: Context, photo: { photoId: string }) {
  await ctx.db.collectionPhotos.photoId.delete(photo.photoId)
  for (const like of await ctx.db.collectionPhotoLikes.photoId.filter(photo.photoId)) await ctx.db.collectionPhotoLikes.key.delete(like.key)
  await ctx.db.collectionPhotoDeletions.insert({ photoId: photo.photoId })
  touchAdmin(ctx)
}

export async function dropCollectionRowPhotos(ctx: Context, key: string) {
  for (const photo of await ctx.db.collectionPhotos.row.filter(key)) await dropCollectionPhoto(ctx, photo)
}

export const lookUpArmySummaries = readProcedure({ lookups: t.string() }, async (tx, input) => {
  const lookups = decodePayload(armySummaryLookupSchema.array().max(ARMY_SUMMARIES_MAX), input.lookups, 'Invalid army summaries')
  const owners = new Map(lookups.map(({ key, userId }) => [key, userId]))
  const rows = lookups.length ? await tx.db.armySummaries.key.filterAny([...owners.keys()]) : []
  return rows.filter((row) => owners.get(row.key) === row.userId)
})

export const armySummaryCount = readProcedure({}, async (tx) => tx.db.armySummaries.count())

/** Whether the list a summary was priced for is still there, its owner's, and public. */
async function summarySourceHolds(tx: Context, row: StoredArmySummary) {
  if (row.battleId === null) {
    const roster = await tx.db.rosters.id.find(row.key)
    return roster?.userId === row.userId && roster.visibility === 'public'
  }
  const battle = await tx.db.battles.id.find(row.battleId)
  if (row.key !== `${battle?.token}:${row.userId}`) return false
  if (!(await tx.db.battleUsers.battleId.filter(row.battleId)).some((seat) => seat.userId === row.userId)) return false
  return playedInPublic(tx, row.battleId)
}

/** Stores each summary whose list is still there and public; one deleted or hidden since is left out. */
export const storeArmySummaries = procedure({ rows: t.string() }, async (tx, input) => {
  const rows = decodePayload(storedArmySummarySchema.array().max(ARMY_SUMMARIES_MAX), input.rows, 'Invalid army summaries')
  for (const row of rows) {
    if (!(await summarySourceHolds(tx, row))) continue
    const { points, problem, fielded, battleId, ...kept } = row
    const next = {
      ...kept,
      battleId: battleId ?? undefined,
      points: points ?? undefined,
      problem: problem ?? undefined,
      fielded: JSON.stringify(fielded),
    }
    if (await tx.db.armySummaries.key.find(row.key)) await tx.db.armySummaries.key.update(next)
    else await tx.db.armySummaries.insert(next)
  }
})
