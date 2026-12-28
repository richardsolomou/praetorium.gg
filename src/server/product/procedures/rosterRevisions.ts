import { and, asc, desc, eq, gt, isNotNull, lt } from 'drizzle-orm'
import {
  ROSTER_REVISIONS_PAGE_SIZE,
  type RosterRevisionKind,
  type RosterSession,
  continuesRevision,
  readRosterRevisionContent,
  rosterRevisionContent,
  rosterRevisionNameSchema,
} from '../../../core/rosterRevisions'
import { type RosterTags, TAGGED_ROSTERS_MAX, rosterTagsSchema, tagsOn } from '../../../core/rosterTags'
import { rosterRevisions, rosters } from '../../../db/schema'
import { SenderError, t, type Context, procedure, readProcedure } from '../runtime'
import {
  type StoredRoster,
  ownedRoster,
  parseRoster,
  saveRosterIn,
  storedRosterTags,
  saveRosterTags,
  safeNumber,
  touchProduct,
  validId,
} from '.'

type RevisionRow = typeof rosterRevisions.$inferSelect

const revisionId = (rosterId: string, position: number) => `${rosterId}:${position}`

export async function headRevision(tx: Context, rosterId: string): Promise<RevisionRow | null> {
  const [row] = await tx.sql
    .select()
    .from(rosterRevisions)
    .where(eq(rosterRevisions.rosterId, rosterId))
    .orderBy(desc(rosterRevisions.position))
    .limit(1)
  return row ?? null
}

/**
 * Whether the list was restored after `readId`, the version a save was written against: any restore when the version
 * is null, as from a reader that saw none, or is gone from the list.
 */
export async function restoredSince(tx: Context, rosterId: string, readId: string | null) {
  const [read] = readId
    ? await tx.sql
        .select({ position: rosterRevisions.position })
        .from(rosterRevisions)
        .where(and(eq(rosterRevisions.id, readId), eq(rosterRevisions.rosterId, rosterId)))
        .limit(1)
    : []
  const [restore] = await tx.sql
    .select({ id: rosterRevisions.id })
    .from(rosterRevisions)
    .where(
      and(eq(rosterRevisions.rosterId, rosterId), eq(rosterRevisions.kind, 'restore'), gt(rosterRevisions.position, read?.position ?? 0)),
    )
    .limit(1)
  return Boolean(restore)
}

async function insertRevision(
  tx: Context,
  roster: { id: string; userId: string },
  position: number,
  fields: { kind: RosterRevisionKind; content: string; sessionId: string | null; startedAt: bigint; endedAt: bigint; closed: boolean },
) {
  const row = { id: revisionId(roster.id, position), rosterId: roster.id, userId: roster.userId, position, name: null, ...fields }
  await tx.sql.insert(rosterRevisions).values(row)
  return row
}

const closeRevision = (tx: Context, row: RevisionRow) =>
  row.closed
    ? Promise.resolve()
    : tx.sql
        .update(rosterRevisions)
        .set({ closed: true })
        .where(eq(rosterRevisions.id, row.id))
        .then(() => {})

/**
 * Keeps the list as it was before this write as a version when no version holds it yet: a list saved before versions existed,
 * or changed by a write that keeps none (a retired-rules conversion, an older server). Returns the newest version after it.
 */
async function keptBefore(tx: Context, before: StoredRoster, at: bigint) {
  const head = await headRevision(tx, before.id)
  const content = rosterRevisionContent(before)
  if (head?.content === content) return head
  if (head) await closeRevision(tx, head)
  return insertRevision(tx, before, (head?.position ?? 0) + 1, {
    kind: 'baseline',
    content,
    sessionId: null,
    // Its edits are older than any session that follows, so it spans from its last save to this one's.
    startedAt: before.updatedAt < at ? before.updatedAt : at,
    endedAt: before.updatedAt < at ? before.updatedAt : at,
    closed: true,
  })
}

/**
 * Called by every content save once the row is written. A save in the newest version's open session extends it; any other
 * starts a version. A save that changes nothing a version keeps writes none. Times come from the device, so an edit made
 * offline keeps the time it was made, though never one past the server's.
 */
export async function recordRosterRevision(
  tx: Context,
  before: StoredRoster | null,
  after: StoredRoster,
  session: RosterSession | null,
  now: bigint,
) {
  const content = rosterRevisionContent(after)
  const head = before ? await keptBefore(tx, before, now) : await headRevision(tx, after.id)
  if (head?.content === content) return head.id
  const at = session && BigInt(session.at) < now ? BigInt(session.at) : now
  const startedAt = session && BigInt(session.startedAt) < at ? BigInt(session.startedAt) : at
  const sessionId = session?.id ?? null
  if (head && continuesRevision({ ...head, endedAt: safeNumber(head.endedAt) }, sessionId, safeNumber(at))) {
    await tx.sql
      .update(rosterRevisions)
      .set({ content, endedAt: at > head.endedAt ? at : head.endedAt })
      .where(eq(rosterRevisions.id, head.id))
    return head.id
  }
  return (
    await insertRevision(tx, after, (head?.position ?? 0) + 1, { kind: 'edit', content, sessionId, startedAt, endedAt: at, closed: false })
  ).id
}

/** The id of the version the list is now, or null for one never saved since versions began. */
export async function headRevisionId(tx: Context, rosterId: string) {
  return (await headRevision(tx, rosterId))?.id ?? null
}

/** Only the id, as every owner's read of a list asks for it. */
export const headRosterRevision = readProcedure({ rosterId: t.string(), userId: t.string() }, async (tx, { rosterId, userId }) => {
  if (!validId(rosterId) || !validId(userId)) throw new SenderError('Invalid roster query')
  if (!(await ownedRoster(tx, rosterId, userId))) return null
  const [row] = await tx.sql
    .select({ id: rosterRevisions.id })
    .from(rosterRevisions)
    .where(and(eq(rosterRevisions.rosterId, rosterId), eq(rosterRevisions.userId, userId)))
    .orderBy(desc(rosterRevisions.position))
    .limit(1)
  return row?.id ?? null
})

export async function deleteRosterRevisions(tx: Context, rosterId: string) {
  await tx.db.rosterRevisions.rosterId.delete(rosterId)
}

const revisionAnswer = (row: RevisionRow) => ({
  id: row.id,
  position: row.position,
  kind: row.kind,
  name: row.name,
  sessionId: row.sessionId,
  startedAt: safeNumber(row.startedAt),
  endedAt: safeNumber(row.endedAt),
  content: row.content,
})

/**
 * The owner's versions newest first, from just before `before` when given. Each page also carries the version before its
 * oldest, so every entry's changes can be read; null for a list that is not the reader's.
 */
export const rosterRevisionsByRoster = readProcedure(
  { rosterId: t.string(), userId: t.string(), before: t.option(t.u32()) },
  async (tx, { rosterId, userId, before }) => {
    if (!validId(rosterId) || !validId(userId)) throw new SenderError('Invalid roster query')
    const roster = await ownedRoster(tx, rosterId, userId)
    if (!roster) return null
    const rows = await tx.sql
      .select()
      .from(rosterRevisions)
      .where(
        and(
          eq(rosterRevisions.rosterId, rosterId),
          eq(rosterRevisions.userId, userId),
          before === undefined ? undefined : lt(rosterRevisions.position, before),
        ),
      )
      .orderBy(desc(rosterRevisions.position))
      .limit(ROSTER_REVISIONS_PAGE_SIZE + 1)
    const page = rows.slice(0, ROSTER_REVISIONS_PAGE_SIZE)
    return {
      // A list with no version yet is shown as its one, current version.
      current: rosterRevisionContent(roster),
      updatedAt: safeNumber(roster.updatedAt),
      locked: roster.locked === true,
      revisions: page.map(revisionAnswer),
      older: rows[ROSTER_REVISIONS_PAGE_SIZE] ? revisionAnswer(rows[ROSTER_REVISIONS_PAGE_SIZE]) : null,
    }
  },
)

/** One version of the owner's list, or null. */
export const rosterRevisionById = readProcedure({ id: t.string(), userId: t.string() }, async (tx, { id, userId }) => {
  if (!validId(id) || !validId(userId)) throw new SenderError('Invalid roster query')
  const row = await tx.db.rosterRevisions.id.find(id)
  if (!row || row.userId !== userId) return null
  const roster = await ownedRoster(tx, row.rosterId, userId)
  if (!roster) return null
  const [newer] = await tx.sql
    .select({ id: rosterRevisions.id })
    .from(rosterRevisions)
    .where(and(eq(rosterRevisions.rosterId, row.rosterId), gt(rosterRevisions.position, row.position)))
    .limit(1)
  return {
    revision: revisionAnswer({ ...row, sessionId: row.sessionId ?? null, name: row.name ?? null }),
    rosterId: roster.id,
    rosterName: roster.name,
    current: !newer,
  }
})

/** Naming a version ends its session, so the name stays on the list as it was named. */
export const nameRosterRevision = procedure({ id: t.string(), userId: t.string(), name: t.string() }, async (tx, { id, userId, name }) => {
  const parsed = rosterRevisionNameSchema.safeParse(name)
  if (!validId(id) || !validId(userId) || !parsed.success) throw new SenderError('Invalid version name')
  const row = await tx.db.rosterRevisions.id.find(id)
  if (!row || row.userId !== userId || !(await ownedRoster(tx, row.rosterId, userId))) return false
  await tx.sql
    .update(rosterRevisions)
    .set({ name: parsed.data || null, closed: true })
    .where(eq(rosterRevisions.id, id))
  await touchProduct(tx, userId, 'rosters')
  return true
})

/**
 * Keeps the list as it is now as a version, then makes the chosen one the list, in one transaction. `expectedUpdatedAt` is
 * the list as the reader saw it, so a restore chosen over an edit made since is refused. Sharing, lock, lending, tags and
 * archive stay as they are now; a locked list is refused. A version on retired rules comes back on them, so the editor offers
 * the conversion any such list gets.
 */
export const restoreRosterRevision = procedure(
  { id: t.string(), userId: t.string(), expectedUpdatedAt: t.u64(), now: t.u64() },
  async (tx, { id, userId, expectedUpdatedAt, now }) => {
    if (!validId(id) || !validId(userId)) throw new SenderError('Invalid roster version')
    const row = await tx.db.rosterRevisions.id.find(id)
    if (!row || row.userId !== userId) return { outcome: 'missing' as const }
    const current = await ownedRoster(tx, row.rosterId, userId)
    if (!current) return { outcome: 'missing' as const }
    if (current.locked) return { outcome: 'locked' as const }
    if (current.updatedAt !== expectedUpdatedAt) return { outcome: 'stale' as const }
    const head = await keptBefore(tx, current, now)
    await closeRevision(tx, head)
    if (head.content === row.content)
      return { outcome: 'restored' as const, rosterId: current.id, updatedAt: safeNumber(current.updatedAt) }
    const content = readRosterRevisionContent(row.content)
    const input = parseRoster(
      JSON.stringify({
        id: current.id,
        userId,
        name: content.name,
        automaticName: content.automaticName,
        catalogueId: content.catalogueId,
        detachmentId: content.detachmentId,
        disposition: content.disposition,
        limit: content.limit,
        pointsBudget: content.pointsBudget,
        picks: content.picks,
        prep: content.prep,
        tags: current.tags,
        waivedRules: content.waivedRules,
        optionalRules: content.optionalRules,
        borrowedDetachmentId: content.borrowedDetachmentId,
        visibility: current.visibility,
        source: current.source,
        printedDefaults: content.printedDefaults || undefined,
        // The version's own picks are whole: nothing it lacks is kept from the list as it is now.
        removedAbilities: true,
        customUnits: true,
        combatPatrols: true,
        startingPlans: true,
        now: safeNumber(now),
      }),
    )
    const saved = await saveRosterIn(tx, input, { kind: 'restore', records: content.picks })
    if (saved !== 'updated') throw new Error(`Restoring a version answered ${saved}`)
    const restored = (await tx.db.rosters.id.find(current.id))!
    return { outcome: 'restored' as const, rosterId: current.id, updatedAt: safeNumber(restored.updatedAt) }
  },
)

/** Written by a restore in place of an edit version: closed, so the next save starts its own. */
export async function recordRestoredRevision(tx: Context, after: StoredRoster, now: bigint) {
  const head = await headRevision(tx, after.id)
  const content = rosterRevisionContent(after)
  return (
    await insertRevision(tx, after, (head?.position ?? 0) + 1, {
      kind: 'restore',
      content,
      sessionId: null,
      startedAt: now,
      endedAt: now,
      closed: true,
    })
  ).id
}

// ——— Variants become lists of their own ———

const FLATTEN_PAGE_SIZE = 200

/** Players with a list still in a variant group, after `after` in id order. */
export const usersWithRosterVariants = readProcedure({ after: t.string() }, async (tx, { after }) => {
  const rows = await tx.sql
    .selectDistinct({ userId: rosters.userId })
    .from(rosters)
    .where(and(isNotNull(rosters.baseRosterId), gt(rosters.userId, after)))
    .orderBy(asc(rosters.userId))
    .limit(FLATTEN_PAGE_SIZE)
  return rows.map((row) => row.userId)
})

type Header = Awaited<ReturnType<Context['db']['rosterHeaders']['userId']['filter']>>[number]

const variantMembers = (headers: readonly Header[]) =>
  headers.filter((row) => row.baseRosterId !== undefined && row.baseRosterId !== row.id)

/**
 * The stored tags with each member carrying its group's, unless it has its own entry. Members past the cap on tagged lists
 * stay untagged rather than refuse the flatten, since a player who can't be flattened would keep variants forever.
 */
function fannedTags(tags: RosterTags, headers: readonly Header[]) {
  const lists = new Set(headers.map((row) => row.id))
  // A group whose base was deleted keeps its tags on its members alone.
  const tagged = new Map(Object.entries(tags.tagged).filter(([id]) => lists.has(id)))
  let fanned = 0
  let untagged = 0
  for (const member of variantMembers(headers)) {
    const names = tagsOn(tags, member.baseRosterId!)
    if (!names.length || tagged.has(member.id)) continue
    if (tagged.size >= TAGGED_ROSTERS_MAX) {
      untagged++
      continue
    }
    tagged.set(member.id, [...names])
    fanned++
  }
  return { tagged, fanned, untagged }
}

/**
 * A player's tags as each list carries them. Until the flatten runs for a player, a variant reads its group's, so the
 * library, which no longer knows the groups, shows the tags the player gave them.
 */
export async function rosterTagsOfLists(tx: Context, userId: string): Promise<RosterTags> {
  const tags = await storedRosterTags(tx, userId)
  if (!Object.keys(tags.tagged).length) return tags
  const headers = await tx.db.rosterHeaders.userId.filter(userId)
  return variantMembers(headers).length ? { tagged: Object.fromEntries(fannedTags(tags, headers).tagged) } : tags
}

/**
 * Every member of a player's variant groups becomes a list of its own, keeping its id, name, sharing, lock and archive, and
 * carrying its group's tags (from the folders saved before tags for a player with none yet), archived lists and lists whose
 * base was deleted included. Read from one snapshot of the groups and written in the same transaction, so a tag change never
 * lands between them; a list is not edited, so it keeps its version and no device's queued edit of it conflicts. Changes
 * nothing for a player already flattened.
 */
export async function flattenRosterVariantsIn(tx: Context, userId: string, now: bigint) {
  const headers = await tx.db.rosterHeaders.userId.filter(userId)
  // A row naming itself as its base is no member, but is cleared too, so no player is left for the next run to find.
  const grouped = headers.filter((row) => row.baseRosterId !== undefined)
  if (!grouped.length) return { lists: 0, tagged: 0, untagged: 0 }
  const members = variantMembers(headers)
  // Read through the group mapping before it is cleared, so each group's key still names its tags.
  const { tagged, fanned, untagged } = fannedTags(await storedRosterTags(tx, userId), headers)
  if (fanned) {
    const next = rosterTagsSchema.safeParse({ tagged: Object.fromEntries(tagged) })
    if (!next.success) throw new SenderError('Flattening these variants would pass the tag limits')
    await saveRosterTags(tx, userId, next.data, now)
  }
  // A variant keeps its base as the list it was made from, a base deleted since too, so the library still says where it
  // came from; the list it was copied from before it was a variant is the older story.
  for (const member of grouped) {
    const row = await tx.db.rosters.id.find(member.id)
    if (!row) continue
    const madeFrom = row.baseRosterId !== undefined && row.baseRosterId !== row.id ? row.baseRosterId : row.copiedFromRosterId
    await tx.db.rosters.id.update({ ...row, baseRosterId: undefined, copiedFromRosterId: madeFrom })
  }
  if (members.length && !(await tx.db.separatedRosterVariants.userId.find(userId)))
    await tx.db.separatedRosterVariants.insert({ userId, at: now })
  await touchProduct(tx, userId, 'rosters')
  return { lists: members.length, tagged: fanned, untagged }
}

export const flattenRosterVariants = procedure({ userId: t.string(), now: t.u64() }, async (tx, { userId, now }) => {
  if (!validId(userId)) throw new SenderError('Invalid user ID')
  return flattenRosterVariantsIn(tx, userId, now)
})

export const rosterVariantsSeparated = readProcedure({ userId: t.string() }, async (tx, { userId }) => {
  if (!validId(userId)) throw new SenderError('Invalid user ID')
  return Boolean(await tx.db.separatedRosterVariants.userId.find(userId))
})

/** What the flatten would change for a player, without changing it, for a dry run against a copy of the data. */
export const rosterVariantsOf = readProcedure({ userId: t.string() }, async (tx, { userId }) => {
  if (!validId(userId)) throw new SenderError('Invalid user ID')
  const headers = await tx.db.rosterHeaders.userId.filter(userId)
  const members = variantMembers(headers)
  if (!members.length) return { lists: 0, tagged: 0, untagged: 0 }
  const { fanned, untagged } = fannedTags(await storedRosterTags(tx, userId), headers)
  return { lists: members.length, tagged: fanned, untagged }
})
