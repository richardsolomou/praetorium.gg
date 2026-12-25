import { createHash } from 'node:crypto'
import { setTimeout as sleep } from 'node:timers/promises'
import { z } from 'zod'
import { groupBy } from '../core/collections'
import { fetchWithRetry } from './fetch'
import { MINI_HEADQUARTERS_RESULTS } from './miniHeadquartersLists'

const LISTHAMMER = 'https://listhammer.info'
const HEADERS = { 'user-agent': 'praetorium.gg (+https://praetorium.gg)' }
/** Its owner agreed to these reads. They stay on the pages its robots.txt leaves open, one at a time. */
const PAUSE_MS = 1000

/** Its 40k faction pages, each holding the newest 25 undefeated and one-loss lists. Its Age of Sigmar factions share the address. */
export const LISTHAMMER_FACTIONS = [
  'adepta-sororitas',
  'adeptus-custodes',
  'adeptus-mechanicus',
  'aeldari',
  'astra-militarum',
  'black-templars',
  'blood-angels',
  'chaos-daemons',
  'chaos-knights',
  'chaos-space-marines',
  'dark-angels',
  'death-guard',
  'deathwatch',
  'drukhari',
  'emperors-children',
  'genestealer-cult',
  'grey-knights',
  'imperial-agents',
  'imperial-knights',
  'leagues-of-votann',
  'necrons',
  'orks',
  'space-marines',
  'space-wolves',
  'tau-empire',
  'thousand-sons',
  'tyranids',
  'world-eaters',
] as const

const row = z.object({
  eventId: z.string().min(1).max(200),
  eventUid: z.string().regex(/^[\w-]{1,64}$/),
  eventName: z.string().trim().min(1).max(300),
  startDate: z.iso.date(),
  numberOfRounds: z.int().positive(),
  numberOfPlayers: z.int().positive(),
  listId: z.string().min(1).max(128),
  listText: z.string().max(100_000),
  wins: z.int().nonnegative(),
  losses: z.int().nonnegative(),
  draws: z.int().nonnegative(),
})
type Row = z.infer<typeof row>

const heldList = z.object({
  /** The faction page it was read from, whose next read can correct it. */
  faction: z.string(),
  list: z.string(),
  record: z.string(),
  event: z.object({
    eventId: z.string(),
    name: z.string(),
    url: z.string(),
    date: z.iso.date(),
    rounds: z.number(),
    player_count: z.number(),
  }),
})
type HeldList = z.infer<typeof heldList>
export const listhammerPages = z.object({ fetchedAt: z.number(), lists: z.array(heldList) })
export type ListhammerPages = z.infer<typeof listhammerPages>

/** The values Nuxt writes into a page as one flat array, in which every nested value is the index of another entry. */
function nuxtData(html: string): unknown {
  const text = /<script[^>]*id="__NUXT_DATA__"[^>]*>([\s\S]*?)<\/script>/.exec(html)?.[1]
  const values: unknown = text && JSON.parse(text)
  if (!Array.isArray(values)) throw new Error('Listhammer page holds no data')
  const read = (index: unknown, depth: number): unknown => {
    if (typeof index !== 'number' || index < 0 || depth > 12) return undefined
    const value: unknown = values[index]
    if (Array.isArray(value)) {
      // A wrapped value names its wrapper first, such as ["ShallowReactive", 3].
      return typeof value[0] === 'string' ? read(value[1], depth + 1) : value.map((entry) => read(entry, depth + 1))
    }
    if (value && typeof value === 'object')
      return Object.fromEntries(Object.entries(value).map(([key, entry]) => [key, read(entry, depth + 1)]))
    return value
  }
  return read(0, 0)
}

/** The lists a faction page shows, newest event first, and how many more it holds in a shape this can't read. */
export function listhammerRows(html: string) {
  const page = z.object({ data: z.record(z.string(), z.unknown()) }).parse(nuxtData(html))
  const recent = Object.entries(page.data).find(([key]) => key.startsWith('recentLists-40k-'))?.[1]
  const { result } = z.object({ result: z.array(z.unknown()) }).parse(recent)
  const rows = result.flatMap((entry) => row.safeParse(entry).data ?? [])
  return { rows, unread: result.length - rows.length }
}

/** An event's own address where its ID says which platform ran it, so the same event from another source is recognised. */
function eventUrl({ eventId, eventUid }: Row) {
  if (/^[A-Za-z0-9]{12}$/.test(eventId)) return `https://www.bestcoastpairings.com/event/${eventId}`
  if (eventId.startsWith('mhq:')) return `${MINI_HEADQUARTERS_RESULTS}/${eventId.slice('mhq:'.length)}`
  return `${LISTHAMMER}/events/${eventUid}`
}

/** Events post their scores a round at a time, so a list counts once its player has played the rounds everyone does. */
const played = ({ wins, losses, draws, numberOfRounds }: Row) => wins + losses + draws >= Math.min(numberOfRounds, 5)

/**
 * Reads every faction page and folds it into the lists read before, which each page has long since scrolled past. A list
 * that left a page while newer than its oldest entry has been corrected or has lost again, so it goes. A failed page keeps
 * what is held and is reported once the others are read.
 */
export async function listhammerLists(
  held: readonly HeldList[],
  writeList: (id: string, text: string) => Promise<void>,
  now = new Date(),
): Promise<{ pages: ListhammerPages; failure: unknown }> {
  const lists = new Map(held.map((entry) => [entry.list, entry]))
  let failure: unknown = null
  for (const faction of LISTHAMMER_FACTIONS) {
    try {
      const response = await fetchWithRetry(`${LISTHAMMER}/factions/${faction}`, { headers: HEADERS })
      if (!response.ok) throw new Error(`Listhammer answered ${response.status} for ${faction}`)
      const { rows, unread } = listhammerRows(await response.text())
      // An unreadable row could be any held list, so nothing counts as gone from its page.
      const oldest = unread ? undefined : rows.map(({ startDate }) => startDate).toSorted()[0]
      for (const [id, entry] of lists) if (oldest && entry.faction === faction && entry.event.date > oldest) lists.delete(id)
      for (const found of rows) {
        const text = found.listText.trim()
        if (!text || !played(found)) continue
        const list = createHash('sha256').update(`listhammer ${found.listId}`).digest('hex').slice(0, 32)
        await writeList(list, text)
        lists.set(list, {
          faction,
          list,
          record: `W${found.wins} L${found.losses} D${found.draws}`,
          event: {
            eventId: found.eventId,
            name: found.eventName,
            url: eventUrl(found),
            date: found.startDate,
            rounds: found.numberOfRounds,
            player_count: found.numberOfPlayers,
          },
        })
      }
      if (unread) throw new Error(`${unread} lists are in a shape this can't read`)
    } catch (error) {
      failure ??= new Error(`Listhammer's ${faction} page could not be read`, { cause: error })
    }
    await sleep(PAUSE_MS)
  }
  // A read that failed part way leaves the lists stale, so the next refresh tries again whoever runs it.
  return { pages: { fetchedAt: failure ? 0 : now.getTime(), lists: [...lists.values()] }, failure }
}

/** The held lists as the events they were played at, naming no player. */
export const listhammerEvents = (lists: readonly HeldList[]) =>
  [...groupBy(lists, ({ event }) => event.eventId).values()].map((held) => ({
    ...held[0]!.event,
    source: 'listhammer' as const,
    players: held.map(({ record, list }) => ({ record, list })),
  }))
