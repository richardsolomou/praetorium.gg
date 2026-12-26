import type { QueryClient } from '@tanstack/react-query'
import { sealedEventQuery, sealedEventRosterQuery } from '../queries/sealedEvents'
import { chunks } from '../../core/collections'
import { SAVED_COPIES_BATCH } from '../../contracts/savedCopies'
import { nextTask } from '../../shared/nextTask'
import { copied } from './copying'

/** How far ahead of the service this device's clock may run before a held sealed roster could predate its seal. */
export const SEALED_CLOCK_MARGIN_MS = 5 * 60_000

/**
 * A sealed list's units change only when it is sealed again, so one read well after its `sealedAt` is not downloaded again. Its player may
 * replan where they start on any device once it is revealed, so theirs is, for as long as its last read left the plan open.
 */
export async function prepareSealedEvents(
  client: QueryClient,
  sealedEvents: readonly { token: string; personal: boolean }[],
  viewerId: string,
  current: () => boolean,
  idle: () => Promise<void> = nextTask,
) {
  const lists: { token: string; eventToken: string; userId: string }[] = []
  for (const batch of chunks(
    sealedEvents.filter((summary) => summary.personal),
    SAVED_COPIES_BATCH,
  )) {
    await idle()
    if (!current()) return
    const opened = await Promise.allSettled(
      batch.map(({ token }) =>
        copied('openSealedEvent', { token }, () => client.query({ ...sealedEventQuery(token), staleTime: Infinity })),
      ),
    )
    for (const [at, result] of opened.entries()) {
      const saved = result.status === 'fulfilled' ? result.value : null
      if (!saved) continue
      const { token } = batch[at]!
      for (const entry of saved.entries) {
        if (!entry.submitted || (!saved.revealedAt && entry.userId !== viewerId)) continue
        const held = client.getQueryState(sealedEventRosterQuery(token, saved.eventToken, entry.userId).queryKey)
        const own = entry.userId === viewerId
        const changedAt = entry.sealedAt === null ? Infinity : own ? Math.max(entry.sealedAt, saved.revealedAt ?? 0) : entry.sealedAt
        if (held?.data && !(own && held.data.planning) && held.dataUpdatedAt >= changedAt + SEALED_CLOCK_MARGIN_MS) continue
        lists.push({ token, eventToken: saved.eventToken, userId: entry.userId })
      }
    }
  }
  for (const batch of chunks(lists, SAVED_COPIES_BATCH)) {
    await idle()
    if (!current()) return
    await Promise.allSettled(
      batch.map((list) =>
        copied('openSealedEventRoster', list, () =>
          client.query({ ...sealedEventRosterQuery(list.token, list.eventToken, list.userId), staleTime: 0 }),
        ),
      ),
    )
  }
}
