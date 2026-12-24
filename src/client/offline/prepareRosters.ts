import type { QueryClient } from '@tanstack/react-query'
import { ROSTER_LIBRARY_BATCH_SIZE } from '../../core/rosterLibrary'
import { savedRosterPageQuery, rosterAccessQuery } from '../queries/rosters'
import type { savedRosterSummaries } from '../functions'
import { sortRosters } from '../../core/rosterSort'
import { localDocument, type LocalRoster } from './localRuntime'
import { nextTask } from '../../shared/nextTask'
import { chunks } from '../../core/collections'
import { SAVED_COPIES_BATCH } from '../../contracts/savedCopies'
import { copied } from './copying'

export async function prepareRosters(
  client: QueryClient,
  summaries: Awaited<ReturnType<typeof savedRosterSummaries>>,
  current: () => boolean,
  idle: () => Promise<void> = nextTask,
) {
  const rosters = sortRosters(summaries, 'updated-desc')
  for (const batch of chunks(rosters, ROSTER_LIBRARY_BATCH_SIZE)) {
    await idle()
    if (!current()) return
    await Promise.all(batch.map((roster) => client.query({ ...savedRosterPageQuery(roster.id), staleTime: Infinity }).catch(() => {})))
  }
  for (const batch of chunks(rosters, SAVED_COPIES_BATCH)) {
    await idle()
    if (!current()) return
    const saved = await Promise.all(batch.map(({ id }) => localDocument<LocalRoster | null>(`roster:${id}`)))
    if (!current()) return
    const outdated = batch.filter(({ updatedAt }, at) => !((saved[at]?.updatedAt ?? -Infinity) >= updatedAt))
    await Promise.allSettled(
      outdated.map(({ id }) => copied('rosterAccess', { id }, () => client.query({ ...rosterAccessQuery(id), staleTime: 0 }))),
    )
  }
}
