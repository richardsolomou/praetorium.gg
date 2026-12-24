import { z } from 'zod'
import { catalogueEditionSummarySchema } from '../core/catalogueEdition'

const time = z.number().int().nonnegative()
const standingTotals = {
  rating: z.number().int(),
  battles: z.number().int().nonnegative(),
  won: z.number().int().nonnegative(),
  lost: z.number().int().nonnegative(),
  drawn: z.number().int().nonnegative(),
  points: z.number(),
}

/** A finished battle as `battle_results` holds it: what the leaderboard and achievements need, without folding its log. */
export const battleResultSchema = z.object({
  token: z.string(),
  playerIds: z.array(z.string()),
  sides: z.array(z.number().int()),
  scores: z.array(z.number()),
  concededBy: z.string().nullable(),
  manual: z.boolean(),
  /** Set where the score was entered for a game not tracked here, which the leaderboard never counts. */
  reported: z.literal(true).optional(),
  /** The catalogue list each seat brought, so its army is named from whichever catalogue reads it. */
  built: z.array(
    z
      .object({ catalogueId: z.string(), edition: catalogueEditionSummarySchema.pick({ id: true, name: true, status: true }).optional() })
      .nullable(),
  ),
  /** The saved list each seat fielded and its name then, which tell a player's lists' play history. */
  rosterIds: z.array(z.string().nullable()).optional(),
  rosterNames: z.array(z.string().nullable()).optional(),
  eventToken: z.string().nullable().optional(),
  sealedEventToken: z.string().nullable().optional(),
})
export type BattleResult = z.infer<typeof battleResultSchema>

export const storedBattleResultSchema = z.object({ battleId: z.string(), finishedAt: time, result: z.string() })

/** A result as the refresh writes it, with what the administrators' leaderboard check reads beside it. */
export const battleResultWriteSchema = storedBattleResultSchema.extend({
  handPoints: z.number().int().nonnegative().nullable().default(null),
  playedMs: time.nullable().default(null),
})

/** What administrators keep off the leaderboard, who decided it and when; for administrators only beyond the IDs. */
export const leaderboardExclusionSchema = z.object({
  kind: z.enum(['battle', 'player']),
  subjectId: z.string(),
  excludedBy: z.string().nullable(),
  excludedAt: time,
})
export type LeaderboardExclusion = z.infer<typeof leaderboardExclusionSchema>

/** A battle an administrator judged fine, and the reasons (`hintKey`) it was listed for then. */
export const leaderboardReviewSchema = z.object({
  battleId: z.string(),
  reasons: z.array(z.string()),
  reviewedBy: z.string().nullable(),
  reviewedAt: time,
})

export const leaderboardCheckFactsSchema = z.object({
  battles: z.array(
    z.object({ battleId: z.string(), finishedAt: time, handPoints: z.number().nullable(), playedMs: z.number().nullable() }),
  ),
  pairs: z.array(z.array(storedBattleResultSchema)),
  climbers: z.array(
    z.object({
      playerId: z.string(),
      joinedAt: time,
      battles: z.array(z.object({ battleId: z.string(), at: time, rating: z.number(), others: z.array(z.string()) })),
    }),
  ),
})

/** One seat's standing in one table after a battle: `table` is '' overall, or an army's slug. */
export const standingStepSchema = z.object({
  table: z.string(),
  playerId: z.string(),
  battleId: z.string(),
  finishedAt: time,
  mu: z.number(),
  sigma: z.number(),
  ...standingTotals,
})
export type StandingStep = z.infer<typeof standingStepSchema> & { change: number }

const standingRowSchema = z.object({
  id: z.string(),
  ...standingTotals,
  lastPlayed: time,
})

export const leaderboardSchema = z.array(
  z.object({
    table: z.string(),
    seats: z.number().int().nonnegative(),
    players: z.number().int().nonnegative(),
    rows: z.array(standingRowSchema),
  }),
)

export const playerStandingsSchema = z.object({
  places: z.array(
    z.object({ table: z.string(), place: z.number().int().positive(), of: z.number().int().positive(), standing: standingRowSchema }),
  ),
  history: z.array(z.object({ at: time, rating: z.number().int() })),
})

export const ratingChangesSchema = z.array(z.object({ token: z.string(), changes: z.record(z.string(), z.number().int()) }))

export type StandingsVersions = { results: string; ratings: string }
