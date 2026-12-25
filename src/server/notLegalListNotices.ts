import { NAMED_ROSTERS, NOT_LEGAL_REASON_MAX, type Notice, noticeSubjectSchema } from '../core/notifications'
import { rosterUseError } from '../core/rosterLegality'
import { withHeldVs } from '../core/savedPicks'
import { clipped } from '../core/text'
import type { AppDatabase } from '../db/database'
import { activeRosters, type FrozenPickNoticeRun, keptUnitsOf, type StoredRoster, tellOwnersOnce } from './frozenPickNotices'

/**
 * The save, so an edit since is never read as the data's doing, and the points, so a list the points notice speaks for
 * isn't told twice.
 */
export type LegalListMark = { id: string; updatedAt: number; points: number }

type PricedList = Parameters<typeof rosterUseError>[0] & { units: readonly { key: number }[] }

export type NotLegalListRun = Omit<FrozenPickNoticeRun, 'price'> & { price: (roster: StoredRoster) => PricedList | null }

const KIND = 'roster-not-legal'

/** As its owner is served it and the editor prices it. */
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

/** For a later `notLegalListNotices` to compare with. */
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

function noticeOf(userId: string, lists: readonly { id: string; name: string; reason: string }[]): Notice {
  const named = lists
    .toSorted((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id))
    .slice(0, NAMED_ROSTERS)
    .map(({ id, name, reason }) => ({
      id,
      name: name || 'Unnamed roster',
      reason: clipped(reason, NOT_LEGAL_REASON_MAX),
    }))
  const subject = noticeSubjectSchema.parse({ kind: KIND, rosters: named, count: lists.length })
  // No player caused it, so no recipient is left out as its sender.
  return { ...subject, actorId: '', recipientIds: [userId] }
}

/**
 * A list saved since is left to the editor, one with units to reselect to `frozenPickNotices`, and one whose points
 * moved to the points notice; an owner who already holds a notice is skipped, so a rerun sends none unless the kept
 * notice has aged out (90 days, or 50 newer ones).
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
