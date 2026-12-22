import { NAMED_ROSTERS, NOT_LEGAL_REASON_MAX, type Notice, noticeSubjectSchema } from '../core/notifications'
import { rosterUseError } from '../core/rosterLegality'
import { withHeldVs } from '../core/savedPicks'
import type { AppDatabase } from '../db/database'
import { activeRosters, type FrozenPickNoticeRun, keptUnitsOf, type StoredRoster, tellOwnersOnce } from './frozenPickNotices'

/**
 * A list `legalLists` read as legal: its save, so an edit since is never read as the data's doing, and its points, so a
 * list the points notice speaks for isn't told twice.
 */
export type LegalListMark = { id: string; updatedAt: number; points: number }

type PricedList = Parameters<typeof rosterUseError>[0] & { units: readonly { key: number }[] }

/** What a run reads beside the database, as `frozenPickNotices` reads it, with the reasons a price gives. */
export type NotLegalListRun = Omit<FrozenPickNoticeRun, 'price'> & { price: (roster: StoredRoster) => PricedList | null }

const KIND = 'roster-not-legal'

/** A list as its owner is served it and the editor prices it: its points, why it can't be fielded, and its units to reselect. */
async function assessed(stored: StoredRoster, run: Pick<NotLegalListRun, 'serve' | 'price'>) {
  const roster = await run.serve(stored)
  const price = run.price({ ...roster, picks: roster.picks.map(withHeldVs) })
  if (!price) return null
  return {
    points: price.points,
    reason: rosterUseError(price, roster),
    toReselect: keptUnitsOf(roster, new Set(price.units.map((unit) => unit.key))).length,
  }
}

/** Each active list that is legal as the running code and data read it, for a later `notLegalListNotices` to compare with. */
export async function legalLists(database: AppDatabase, run: Pick<NotLegalListRun, 'serve' | 'price'>) {
  const legal: LegalListMark[] = []
  const counts = { notLegal: 0, unpriced: 0 }
  for await (const { roster } of activeRosters(database)) {
    const list = await assessed(roster, run)
    if (!list) counts.unpriced++
    else if (list.reason) counts.notLegal++
    else legal.push({ id: roster.id, updatedAt: roster.updatedAt, points: list.points })
  }
  return { legal, counts }
}

/** One owner's notice: their lists by name, each with the reason the app gives for it. */
function noticeOf(userId: string, lists: readonly { id: string; name: string; reason: string }[]): Notice {
  const named = lists
    .toSorted((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id))
    .slice(0, NAMED_ROSTERS)
    .map(({ id, name, reason }) => ({
      id,
      name: name || 'Unnamed roster',
      reason: reason.length > NOT_LEGAL_REASON_MAX ? `${reason.slice(0, NOT_LEGAL_REASON_MAX - 1)}…` : reason,
    }))
  const subject = noticeSubjectSchema.parse({ kind: KIND, rosters: named, count: lists.length })
  // No player caused it, so no recipient is left out as its sender.
  return { ...subject, actorId: '', recipientIds: [userId] }
}

/**
 * Tells each owner, once, which of their active lists `legalBefore` read as legal are not legal now, when nothing else
 * says so: one `roster-not-legal` notice an owner naming each list's reason. A list saved since is left to the editor,
 * one with units to reselect to the reselect notice (`frozenPickNotices`), and one whose points moved to the points
 * notice. An owner who already holds one is skipped, so a rerun sends none; Praetorium keeps a notice up to 90 days and
 * 50 newer ones, so a rerun after that could tell them again. Without `send` it only counts. It sends in batches and
 * checks `stop` before each.
 */
export async function notLegalListNotices(
  database: AppDatabase,
  run: NotLegalListRun & { legalBefore: ReadonlyMap<string, LegalListMark> },
) {
  const counts = { compared: 0, savedSince: 0, unpriced: 0, stillLegal: 0, toReselect: 0, repriced: 0, lists: 0 }
  const held: { userId: string; id: string; name: string; reason: string }[] = []
  for await (const { userId, roster } of activeRosters(database)) {
    const before = run.legalBefore.get(roster.id)
    if (!before) continue
    counts.compared++
    if (roster.updatedAt !== before.updatedAt) {
      counts.savedSince++
      continue
    }
    const list = await assessed(roster, run)
    if (!list) counts.unpriced++
    else if (!list.reason) counts.stillLegal++
    else if (list.toReselect) counts.toReselect++
    else if (list.points !== before.points) counts.repriced++
    else {
      held.push({ userId, id: roster.id, name: roster.name, reason: list.reason })
      counts.lists++
    }
  }
  return { ...counts, ...(await tellOwnersOnce(database, run, KIND, held, noticeOf)) }
}
