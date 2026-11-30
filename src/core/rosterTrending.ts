import { z } from 'zod'
import { playedArmyFilterSchema, rosterDiscoveryFilterSchema } from './rosterDiscovery'
import { tournamentDiscoveryFilterSchema, tournamentListIdSchema } from './tournamentDiscovery'

export const ROSTER_ENGAGEMENT_DAYS = 14
export const ROSTER_ACTIVITY_BATCH_SIZE = 48
export type RosterEngagement = { keeps: number; opens: number }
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

const trendingCursor = z.object({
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
