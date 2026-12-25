import type { QueryClient } from '@tanstack/react-query'
import { sealedEventQuery, sealedEventRosterQuery } from '../queries/sealedEvents'
import { chunks } from '../../core/collections'
import { SAVED_COPIES_BATCH } from '../../contracts/savedCopies'
import { nextTask } from '../../shared/nextTask'
import { copied } from './copying'

/** How far ahead of the service this device's clock may run before a held sealed roster could predate its seal. */
export const SEALED_CLOCK_MARGIN_MS = 5 * 60_000

/**
 * Saves each event this player takes part in, and every sealed list in it they may read. A sealed list only changes when
 * it is sealed again, so one this device read well after its `sealedAt` is that list and is not downloaded again.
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
        if (entry.sealedAt !== null && held?.data && held.dataUpdatedAt >= entry.sealedAt + SEALED_CLOCK_MARGIN_MS) continue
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
