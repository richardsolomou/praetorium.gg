import { z } from 'zod'
import { playedArmyFilterSchema, rosterDiscoveryFilterSchema } from './rosterDiscovery'
import { tournamentDiscoveryFilterSchema, tournamentListIdSchema } from './tournamentDiscovery'
import { DAY_MS } from './listFilter'

export const ROSTER_ENGAGEMENT_DAYS = 14
export const ROSTER_ENGAGEMENT_WINDOW = ROSTER_ENGAGEMENT_DAYS * DAY_MS
export const ROSTER_ACTIVITY_BATCH_SIZE = 48
export const rosterEngagementSchema = z.object({ keeps: z.int().nonnegative(), opens: z.int().nonnegative() })
export type RosterEngagement = z.infer<typeof rosterEngagementSchema>
export type RosterActivity = { key: string; counts?: RosterEngagement }
export const rosterActivityKeySchema = z.string().regex(/^[0-9a-f]{64}\.[A-Za-z0-9_-]{43}$/)

const id = z.string().min(1).max(128)
export const discoverListSchema = z.discriminatedUnion('source', [
  z.object({ source: z.literal('community'), id }),
  z.object({ source: z.literal('played'), id, playerId: id }),
  z.object({ source: z.literal('tournament'), id: tournamentListIdSchema }),
])
export type DiscoverList = z.infer<typeof discoverListSchema>
export const discoverListKey = (list: DiscoverList) =>
  list.source === 'played' ? `played:${list.id}:${list.playerId}` : `${list.source}:${list.id}`

export const trendingCursor = z.object({
  key: z.string().regex(/^[0-9a-f]{64}$/),
  reuse: z.int().nonnegative(),
  opens: z.int().nonnegative(),
  at: z.int().nonnegative(),
  asOf: z.int().nonnegative(),
})
export type TrendingCursor = z.infer<typeof trendingCursor>
export const trendingFilters = z.object({
  community: rosterDiscoveryFilterSchema.optional(),
  played: playedArmyFilterSchema.optional(),
  tournament: tournamentDiscoveryFilterSchema.optional(),
})
export type TrendingFilters = z.output<typeof trendingFilters>
export const trendingPageSchema = trendingFilters.extend({ before: trendingCursor.nullable().default(null) })

export const rankedRosterEngagementSchema = z.object({
  list: discoverListSchema,
  cursor: trendingCursor,
  engagement: rosterEngagementSchema,
})

type ActivityRow = { list: string; listKey: string; kept: boolean; at: bigint }

function compareRank(a: TrendingCursor, b: TrendingCursor) {
  return b.reuse - a.reuse || b.opens - a.opens || b.at - a.at || (a.key < b.key ? -1 : Number(a.key > b.key))
}

export function rankRosterEngagement(activity: Iterable<ActivityRow>, asOf: number, before: TrendingCursor | null) {
  const ranked = new Map<string, { list: string; cursor: TrendingCursor; engagement: RosterEngagement }>()
  for (const row of activity) {
    const at = Number(row.at)
    if (at <= asOf - ROSTER_ENGAGEMENT_WINDOW || at > asOf) continue
    let entry = ranked.get(row.listKey)
    if (!entry) {
      entry = { list: row.list, cursor: { asOf, key: row.listKey, reuse: 0, opens: 0, at }, engagement: { keeps: 0, opens: 0 } }
      ranked.set(row.listKey, entry)
    }
    if (row.kept) {
      entry.engagement.keeps++
      entry.cursor.reuse += 0.5 ** ((asOf - at) / (3 * DAY_MS))
    } else {
      entry.engagement.opens++
      entry.cursor.opens++
    }
    entry.cursor.at = Math.max(entry.cursor.at, at)
  }
  return [...ranked.values()]
    .map(({ cursor, ...entry }) => ({ ...entry, cursor: { ...cursor, reuse: Math.round(cursor.reuse * 1_000_000) } }))
    .filter(({ cursor }) => !before || compareRank(cursor, before) > 0)
    .sort((a, b) => compareRank(a.cursor, b.cursor))
    .slice(0, ROSTER_ACTIVITY_BATCH_SIZE)
    .map(({ cursor, engagement, list }) => ({ cursor, engagement, list: discoverListSchema.parse(JSON.parse(list)) }))
}
