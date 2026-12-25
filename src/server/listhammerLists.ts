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

const PAGE_ROWS = 25
/** How far back a faction is read the first time. */
const CATCH_UP_DAYS = 31
/** How far before its last read a faction is read again, as results from a weekend are posted and corrected into the week. */
const OVERLAP_DAYS = 3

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
  /** Null for a player who submitted no list, whose text says nothing. */
  listId: z.string().min(1).max(128).nullable(),
  listText: z.string().max(100_000).nullable(),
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
export const listhammerPages = z.object({
  fetchedAt: z.number(),
  lists: z.array(heldList),
  /** The day each faction was last read back to the read before, by its address. */
  readOn: z.record(z.string(), z.iso.date()).default({}),
  /** The day each was last caught up with, whether or not every page answered. */
  triedOn: z.record(z.string(), z.iso.date()).default({}),
})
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

const filterNames = z.object({ detachmentNames: z.array(z.string()), dispositionNames: z.array(z.string()) })

/** The lists a faction page shows, newest event first, how many more it holds in a shape this can't read, and what narrows it. */
function factionPage(html: string) {
  const page = z.object({ data: z.record(z.string(), z.unknown()) }).parse(nuxtData(html))
  const recent = Object.entries(page.data).find(([key]) => key.startsWith('recentLists-40k-'))?.[1]
  const { result } = z.object({ result: z.array(z.unknown()) }).parse(recent)
  const read = result.map((entry) => ({ entry, found: row.safeParse(entry).data }))
  // A list that lost its text is still a list, so only a row that names none is left out as read.
  const readable = ({ found }: (typeof read)[number]) => found && (found.listId === null || found.listText !== null)
  const names = Object.values(page.data).flatMap((value) => filterNames.safeParse(value).data ?? [])[0]
  return {
    rows: read.flatMap((each) => (readable(each) ? each.found! : [])),
    /** When each row that can't be read was played, null where that can't be read either. */
    unread: read
      .filter((each) => !readable(each))
      .map(({ entry }) => z.object({ startDate: z.iso.date() }).safeParse(entry).data?.startDate ?? null),
    full: result.length >= PAGE_ROWS,
    names,
  }
}

const oldestOf = (rows: readonly Row[]) => rows.map(({ startDate }) => startDate).toSorted()[0]

async function readFactionPage(faction: string, filter: Record<string, string> = {}) {
  // Events of three rounds and up, where the plain page leaves out those under five.
  const query = new URLSearchParams({ includeRtt: 'true', ...filter })
  const response = await fetchWithRetry(`${LISTHAMMER}/factions/${faction}?${query}`, { headers: HEADERS }).finally(() => sleep(PAUSE_MS))
  if (!response.ok) throw new Error(`Listhammer answered ${response.status} for ${faction}`)
  return factionPage(await response.text())
}

/**
 * A faction's lists back to a day. Its pages can't be turned, so where the newest don't reach that far, each Detachment's
 * newest are read, then each of its Force dispositions' where those don't either. What was read before a failure is kept.
 */
async function factionRows(faction: string, since: string | null) {
  const newest = await readFactionPage(faction)
  const rows = [...newest.rows]
  let unread = newest.unread.length
  let failed: unknown = null
  const short = (page: typeof newest) => since !== null && page.full && (oldestOf(page.rows) ?? since) >= since
  // A quiet Detachment's newest go back months further than was asked for.
  const inReach = (day: string | null) => day === null || (since !== null && day >= since)
  const readNarrowed = async (filter: Record<string, string>) => {
    const page = await readFactionPage(faction, filter)
    rows.push(...page.rows.filter(({ startDate }) => inReach(startDate)))
    unread += page.unread.filter(inReach).length
    return short(page)
  }
  if (short(newest))
    try {
      if (!newest.names?.detachmentNames.length) throw new Error('It names no Detachments to read it by')
      for (const detachment of newest.names.detachmentNames)
        if (await readNarrowed({ detachment }))
          for (const disposition of newest.names.dispositionNames) await readNarrowed({ detachment, disposition })
    } catch (error) {
      failed = error
    }
  return { rows, failed, unread, oldest: newest.unread.length ? undefined : oldestOf(newest.rows) }
}

/** An event's own address where its ID says which platform ran it, so the same event from another source is recognised. */
function eventUrl({ eventId, eventUid }: Row) {
  if (/^[A-Za-z0-9]{12}$/.test(eventId)) return `https://www.bestcoastpairings.com/event/${eventId}`
  if (eventId.startsWith('mhq:')) return `${MINI_HEADQUARTERS_RESULTS}/${eventId.slice('mhq:'.length)}`
  return `${LISTHAMMER}/events/${eventUid}`
}

/** Events post their scores a round at a time, so a list counts once its player has played the rounds everyone does. */
const played = ({ wins, losses, draws, numberOfRounds }: Row) => wins + losses + draws >= Math.min(numberOfRounds, 5)

const daysBefore = (day: Date, days: number) => new Date(day.getTime() - days * 86_400_000).toISOString().slice(0, 10)

/**
 * Reads every faction and folds it into the lists read before, which its page has long since scrolled past. A list that left
 * the page while newer than its oldest entry has been corrected or has lost again, so it goes, unless a row there can't be
 * read. A failed page keeps what is held and is reported once the others are read. Only `catchUp` reads past the newest
 * page, which can take hundreds of requests the first time.
 */
export async function listhammerLists(
  held: Omit<ListhammerPages, 'fetchedAt'>,
  writeList: (id: string, text: string) => Promise<void>,
  { now = new Date(), catchUp = false }: { now?: Date; catchUp?: boolean } = {},
): Promise<{ pages: ListhammerPages; failure: unknown }> {
  const lists = new Map(held.lists.map((entry) => [entry.list, entry]))
  const readOn = { ...held.readOn }
  const triedOn = { ...held.triedOn }
  const today = daysBefore(now, 0)
  let failure: unknown = null
  let struggling = false
  for (const faction of LISTHAMMER_FACTIONS) {
    try {
      const last = readOn[faction]
      const since = last ? daysBefore(new Date(last), OVERLAP_DAYS) : daysBefore(now, CATCH_UP_DAYS)
      // Once a day, as a busy weekend keeps a faction's newest page short for days after.
      const reading = catchUp && !struggling && triedOn[faction] !== today
      const { rows, failed, unread, oldest } = await factionRows(faction, reading ? since : null)
      if (oldest) for (const [id, entry] of lists) if (entry.faction === faction && entry.event.date > oldest) lists.delete(id)
      for (const found of rows) {
        const text = found.listText?.trim()
        if (!found.listId || !text || !played(found)) continue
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
      if (reading) triedOn[faction] = today
      if (failed) {
        // The rest wait for the next run, so a site that is slow or refusing isn't sent hundreds more requests.
        struggling = true
        throw failed
      }
      if (unread) throw new Error(`${unread} lists are in a shape this can't read`)
      if (reading) readOn[faction] = today
    } catch (error) {
      failure ??= new Error(`Listhammer's ${faction} page could not be read`, { cause: error })
    }
  }
  // A read that failed part way leaves the lists stale, so the next refresh tries again whoever runs it.
  return { pages: { fetchedAt: failure ? 0 : now.getTime(), lists: [...lists.values()], readOn, triedOn }, failure }
}

/** The held lists as the events they were played at, naming no player. */
export const listhammerEvents = (lists: readonly HeldList[]) =>
  [...groupBy(lists, ({ event }) => event.eventId).values()].map((held) => ({
    ...held[0]!.event,
    source: 'listhammer' as const,
    players: held.map(({ record, list }) => ({ record, list })),
  }))
