import { hash } from 'node:crypto'
import { onEarlierRulesVersion } from '../core/armySummaries'
import { chunks } from '../core/collections'
import { ROSTER_POINTS_MARKS_MAX, rosterPointsChanges } from '../core/rosterPointsMarks'
import { NAMED_ROSTERS, type Notice } from '../core/notifications'
import { holdsMovedIds } from '../core/retiredCatalogueIds'
import { app } from './app'
import type { Notifier } from './pushNotifier'
import { rosterFromRow } from './rosterPersistence'
import { cachedRosterAssessmentsFor } from './rosterPrices'
import type { ProductRepository } from './productRepository'

/** `push_targets` reads at most this many recipients at once. */
const PLAYERS_PER_PAGE = 100

export type PointsNoticeReads = {
  factionIndex: () => Promise<{
    revision: string
    factions: readonly ({ id: string } & Parameters<typeof onEarlierRulesVersion>[0][number])[]
  } | null>
  pricesRevision: (catalogueId: string) => string | null
  assess: (rosters: Parameters<typeof cachedRosterAssessmentsFor>[0]) => Promise<readonly { points: number | null }[]>
}

const appReads: PointsNoticeReads = {
  factionIndex: () => app().factionIndexFor(),
  pricesRevision: (catalogueId) => app().pricesRevision(catalogueId),
  assess: (rosters) => cachedRosterAssessmentsFor(rosters, { background: true }),
}

/**
 * Compares with stored totals, as a data update arrives with a new server as often as with a sync; replacing the record
 * and reading the old one is one transaction, so a second run on the same revision finds nothing to say.
 */
export async function noticeRosterPointsChanges(
  repository: Pick<ProductRepository, 'pushRosters' | 'replaceRosterPointsMarks'>,
  notifier: Notifier,
  reads: PointsNoticeReads = appReads,
) {
  const factionIndex = await reads.factionIndex()
  if (!factionIndex?.revision) return
  // A rollback to an earlier catalogue or earlier prices reads as a revision a newer one replaced, which stores nothing
  // and sends no notice; prices revisions are named too, as they move with the frozen ID maps and the snapshot's own
  // does not.
  const pricedFrom = [...new Set(factionIndex.factions.map(({ id }) => reads.pricesRevision(id) ?? ''))].sort()
  const revision = hash('sha256', JSON.stringify([factionIndex.revision, pricedFrom]))
  // Pricing an earlier released version's list loads that version, so it waits until that version's prices revision
  // moved past its mark; without a prices revision it is left unpriced.
  const earlier = onEarlierRulesVersion(factionIndex.factions)
  let after: string | null = ''
  while (after !== null) {
    const page = await repository.pushRosters(after, PLAYERS_PER_PAGE)
    const marked = new Map(page.marks.map((mark) => [mark.rosterId, mark]))
    const lists = page.rosters.flatMap((row) => {
      const roster = { ...rosterFromRow(row), userId: row.userId }
      // A list holding an ID a map moves waits for `scripts/rewriteRosterIds.ts`, since priced as stored it can miss a
      // unit and report a points change nobody made.
      if (holdsMovedIds(roster)) return []
      const prices = reads.pricesRevision(roster.catalogueId)
      const mark = marked.get(roster.id)
      const current = mark?.revision === prices && mark.updatedAt === roster.updatedAt
      if (earlier(roster.catalogueId) && (prices === null || current)) return []
      return [{ roster, revision: prices ?? revision }]
    })
    const assessments = await reads.assess(lists.map(({ roster }) => roster))
    const priced = lists.flatMap(({ roster, revision: pricedAt }, index) => {
      const { points } = assessments[index]!
      if (points === null) return []
      const { id: rosterId, userId, updatedAt, name } = roster
      return [{ rosterId, userId, revision: pricedAt, updatedAt, points, name: name || 'Unnamed roster' }]
    })
    // Compared by total too: a release can price a list otherwise under the same revision, and a mark left at the old
    // total would read as a points change once the revision moves.
    const moved = priced.filter(({ rosterId, userId, revision: pricedAt, updatedAt, points }) => {
      const mark = marked.get(rosterId)
      return !mark || mark.userId !== userId || mark.revision !== pricedAt || mark.updatedAt !== updatedAt || mark.points !== points
    })
    const previous = []
    // Sent with no marks too, which records the revision as the newest, so a rollback to it later still sends no notice.
    for (const part of moved.length ? chunks(moved, ROSTER_POINTS_MARKS_MAX) : [[]])
      previous.push(
        ...(await repository.replaceRosterPointsMarks(
          revision,
          part.map(({ name: _name, ...mark }) => mark),
        )),
      )
    notifier.notify(
      [...rosterPointsChanges(previous, priced)].map(([userId, changed]): Notice => ({
        kind: 'roster-points-changed',
        // No player caused it, so no recipient is left out as its sender.
        actorId: '',
        recipientIds: [userId],
        rosters: changed.slice(0, NAMED_ROSTERS),
        count: changed.length,
      })),
    )
    after = page.next
  }
}
