import type { QueryClient } from '@tanstack/react-query'
import { battleQuery } from '../queries/battles'
import { SAVED_COPIES_BATCH } from '../../contracts/savedCopies'
import { chunks } from '../../core/collections'
import { nextTask } from '../../shared/nextTask'
import { copied } from './copying'
import { localVersion } from './localRuntime'

/** Downloads each listed battle the device does not already hold at the version its row names, a batch each time the page is idle. */
export async function prepareBattles(
  client: QueryClient,
  battles: readonly { token: string; serverSeq: number }[],
  current: () => boolean,
  idle: () => Promise<void> = nextTask,
) {
  for (const batch of chunks(battles, SAVED_COPIES_BATCH)) {
    await idle()
    if (!current()) return
    const versions = await Promise.all(batch.map((battle) => localVersion(`battle:${battle.token}`)))
    if (!current()) return
    const outdated = batch.filter((battle, at) => versions[at] !== battle.serverSeq)
    await Promise.allSettled(
      outdated.map(({ token }) => copied('openBattle', { token }, () => client.query({ ...battleQuery(token), staleTime: Infinity }))),
    )
  }
}
