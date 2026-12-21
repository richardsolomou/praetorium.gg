import { and, asc, eq, gt, inArray, isNull, like, or } from 'drizzle-orm'
import { chunks, groupBy } from '../core/collections'
import { servedFrozenPick } from '../core/frozenPicks'
import { NAMED_ROSTERS, NAMED_UNITS, type Notice, noticeSubjectSchema } from '../core/notifications'
import { withHeldVs } from '../core/savedPicks'
import type { AppDatabase } from '../db/database'
import { notices, rosters } from '../db/schema'
import { productValue } from './product/procedures/social'
import { rosterFromRow } from './rosterPersistence'

type StoredRoster = ReturnType<typeof rosterFromRow>

/** What a run reads beside the database, and what it sends through; without `send` it is a dry run. */
export type FrozenPickNoticeRun = {
  /**
   * The list as its owner is served it (`servedRoster`): a pick served a published translation builds from VS Data and
   * reads no record, though the capture kept one for it.
   */
  serve: (roster: StoredRoster) => Promise<StoredRoster>
  /** The list priced as the app prices it; null where its rules version doesn't load. */
  price: (roster: StoredRoster) => { units: readonly { key: number }[] } | null
  /** Keeps and pushes notices, answering how many were kept (`storeThenPush`). */
  send?: (sent: readonly Notice[]) => Promise<number>
  /** At most this many owners are sent a notice. */
  limit?: number
  /** Why to stop before the next batch, if the run should. */
  stop?: () => string | undefined
}

const ROSTERS_PER_PAGE = 500
const OWNERS_PER_BATCH = 100
const KIND = 'roster-units-to-reselect'

/** A list's units that read from their kept record: kept for their own build, which the data no longer builds. */
function keptUnitsOf(roster: StoredRoster, built: ReadonlySet<number>) {
  return roster.picks.flatMap((pick, key) => {
    const kept = built.has(key) ? undefined : servedFrozenPick(pick)
    return kept ? [kept.name] : []
  })
}

/** One owner's notice: their lists most kept first, each with its units by name in list order, copies counted. */
function noticeOf(userId: string, lists: readonly { id: string; name: string; units: readonly string[] }[]): Notice {
  const named = lists
    .toSorted((a, b) => b.units.length - a.units.length || a.name.localeCompare(b.name) || a.id.localeCompare(b.id))
    .slice(0, NAMED_ROSTERS)
    .map(({ id, name, units }) => ({
      id,
      name: name || 'Unnamed roster',
      units: [...groupBy(units, (unit) => unit)].slice(0, NAMED_UNITS).map(([unit, copies]) => ({ name: unit, count: copies.length })),
      count: units.length,
    }))
  const subject = noticeSubjectSchema.parse({ kind: KIND, rosters: named, count: lists.length })
  // No player caused it, so no recipient is left out as its sender.
  return { ...subject, actorId: '', recipientIds: [userId] }
}

/** Each active list holding a kept record, after `after` by ID. A text match finds them, as nothing else marks them. */
async function rosterPage(database: AppDatabase, after: string) {
  const rows = await database
    .select()
    .from(rosters)
    .where(and(gt(rosters.id, after), or(isNull(rosters.archived), eq(rosters.archived, false)), like(rosters.picks, '%"frozen"%')))
    .orderBy(asc(rosters.id))
    .limit(ROSTERS_PER_PAGE)
  return rows.map((row) => ({
    id: row.id,
    userId: row.userId,
    roster: rosterFromRow(productValue(row) as Parameters<typeof rosterFromRow>[0]),
  }))
}

/** The owners who already hold this notice, read or not, so a rerun tells nobody twice. */
async function alreadyTold(database: AppDatabase, userIds: readonly string[]) {
  const told = new Set<string>()
  for (const part of chunks(userIds, 1_000)) {
    const rows = await database
      .select({ userId: notices.userId, notice: notices.notice })
      .from(notices)
      .where(and(inArray(notices.userId, part), like(notices.notice, `%${KIND}%`)))
    for (const row of rows) if ((JSON.parse(row.notice) as { kind?: unknown }).kind === KIND) told.add(row.userId)
  }
  return told
}

/**
 * Tells each owner, once, which of their active lists hold units that read from the record `scripts/freezeSavedPicks.ts`
 * kept, because the data no longer builds them: one `roster-units-to-reselect` notice an owner. An owner who already
 * holds one is skipped, so a rerun sends none; Praetorium keeps a notice up to 90 days and 50 newer ones, so a rerun after
 * that could tell them again. Without `send` it only counts. It sends in batches and checks `stop` before each.
 */
export async function frozenPickNotices(database: AppDatabase, run: FrozenPickNoticeRun) {
  const counts = { lists: 0, units: 0, unpriced: 0, owners: 0, alreadyTold: 0, due: 0, sent: 0, stopped: undefined as string | undefined }
  const held: { userId: string; id: string; name: string; units: string[] }[] = []
  let after: string | null = ''
  while (after !== null) {
    const page = await rosterPage(database, after)
    for (const { userId, roster: stored } of page) {
      const roster = await run.serve(stored)
      if (!roster.picks.some((pick) => servedFrozenPick(pick))) continue
      // Priced as the editor prices a served list (`cachedServedRosterPrice`).
      const price = run.price({ ...roster, picks: roster.picks.map(withHeldVs) })
      if (!price) {
        counts.unpriced++
        continue
      }
      const units = keptUnitsOf(roster, new Set(price.units.map((unit) => unit.key)))
      if (!units.length) continue
      held.push({ userId, id: roster.id, name: roster.name, units })
      counts.lists++
      counts.units += units.length
    }
    after = page.length === ROSTERS_PER_PAGE ? page.at(-1)!.id : null
  }

  const owners = groupBy(held, (list) => list.userId)
  counts.owners = owners.size
  const told = await alreadyTold(database, [...owners.keys()])
  counts.alreadyTold = told.size
  const due = [...owners]
    .filter(([userId]) => !told.has(userId))
    .toSorted(([a], [b]) => a.localeCompare(b))
    .slice(0, run.limit)
    .map(([userId, lists]) => noticeOf(userId, lists))
  counts.due = due.length
  if (!run.send) return counts
  for (const batch of chunks(due, OWNERS_PER_BATCH)) {
    counts.stopped = run.stop?.()
    if (counts.stopped) break
    counts.sent += await run.send(batch)
  }
  return counts
}
