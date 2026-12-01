import { createHash } from 'node:crypto'
import { z } from 'zod'
import { tournamentPlacingLimit } from '../core/tournamentDiscovery'
import type { WinningListsObjects } from './winningListsR2'

export const LISTHAMMER_INPUT_PREFIX = 'listhammer-input/'
export const listhammerSnapshot = z.array(
  z.object({
    eventId: z.string().min(1).max(128),
    name: z.string().trim().min(1).max(300),
    url: z.url({ protocol: /^https?$/ }),
    date: z.iso.date(),
    rounds: z.int().positive(),
    player_count: z.int().positive(),
    players: z.array(
      z.object({
        id: z.string().min(1).max(128),
        ranking: z.int().positive(),
        record: z.string().max(80),
        text: z.string().max(100_000).trim().min(1),
      }),
    ),
  }),
)

/** Store the input separately so a publisher using an older cache cannot discard it. */
export async function stageListhammerSnapshot(input: string, objects: WinningListsObjects) {
  listhammerSnapshot.parse(JSON.parse(input))
  const hash = createHash('sha256').update(input).digest('hex')
  await objects.put(`${LISTHAMMER_INPUT_PREFIX}${hash}.json`, new TextEncoder().encode(input), 'application/json')
}

/** Read an offline export of public, completed event placings without calling the site from the refresh job. */
export async function importListhammerSnapshot(input: unknown, writeList: (id: string, text: string) => Promise<void>) {
  const events = []
  for (const { players, ...event } of listhammerSnapshot.parse(input)) {
    const placings = []
    for (const { id, ranking, record, text } of players) {
      if (ranking > tournamentPlacingLimit(event.player_count)) continue
      const list = createHash('sha256').update(`listhammer ${id}`).digest('hex').slice(0, 32)
      await writeList(list, text)
      placings.push({ ranking, record, list })
    }
    if (placings.length) events.push({ ...event, players: placings, source: 'listhammer' as const })
  }
  return events
}
