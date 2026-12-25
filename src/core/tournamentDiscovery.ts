import { z } from 'zod'
import { facetSchema } from './listFilter'
import { rosterDiscoveryFilterSchema } from './rosterDiscovery'

export const EVENT_SIZE_BANDS = [
  { value: 'small', label: 'Under 30 players', below: 30 },
  { value: 'medium', label: '30–59 players', below: 60 },
  { value: 'large', label: '60–99 players', below: 100 },
  { value: 'major', label: '100 players or more', below: Infinity },
] as const

export const tournamentEventSize = (players: number | null) =>
  players === null ? 'unknown' : (EVENT_SIZE_BANDS.find((band) => players < band.below)?.value ?? 'major')

export const tournamentListIdSchema = z.string().regex(/^[0-9a-f]{32}$/)

export const TOURNAMENT_LIST_WINDOW_DAYS = 180

const tournamentCursor = z.object({
  date: z.iso.date(),
  /** `recordRank`; a page opened before records replaced placings sends none, and starts its date over. */
  rank: z.int().min(0).default(0),
  id: z.string().min(1).max(64),
})
export type TournamentDiscoveryCursor = z.infer<typeof tournamentCursor>

export const tournamentDiscoveryFilterSchema = rosterDiscoveryFilterSchema.extend({
  record: facetSchema,
  players: facetSchema,
})
export type TournamentDiscoveryFilter = z.output<typeof tournamentDiscoveryFilterSchema>
export const tournamentDiscoverySchema = tournamentDiscoveryFilterSchema.extend({ before: tournamentCursor.nullable().default(null) })
