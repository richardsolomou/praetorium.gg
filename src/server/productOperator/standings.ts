import type { StandingsViewQuery } from '../../core/standings'
import { z } from 'zod'
import {
  battleResultWriteSchema,
  leaderboardCheckFactsSchema,
  leaderboardExclusionSchema,
  leaderboardReviewSchema,
  leaderboardSchema,
  playerStandingsSchema,
  ratingChangesSchema,
  standingStepSchema,
  storedBattleResultSchema,
  type LeaderboardExclusion,
  type StandingStep,
  type StandingsVersions,
} from '../../contracts/battleResults'
import { achievementStatusSchema } from '../../contracts/achievements'
import type { ProductBase } from './client'

const revision = z.number().int().nonnegative()
const standingsViews = { player: playerStandingsSchema, changes: ratingChangesSchema, achievements: achievementStatusSchema }

export function withStandings<B extends ProductBase>(Base: B) {
  return class StandingsOperations extends Base {
    async claimStandingsRefresh(holder: string, results: string, ratings: string) {
      return this.read(
        'claim_standings_refresh',
        [holder, results, ratings],
        z.discriminatedUnion('state', [
          z.object({ state: z.literal('fresh'), standings: revision }),
          z.object({ state: z.literal('busy'), standings: revision }),
          z.object({
            state: z.literal('claimed'),
            cursor: revision,
            ratingsFrom: revision.nullable(),
            replays: revision,
            standings: revision,
          }),
        ]),
      )
    }

    async saveBattleResults(input: { holder: string; results: z.input<typeof battleResultWriteSchema>[]; removed: string[] }) {
      return this.read(
        'save_battle_results',
        [JSON.stringify(input)],
        z.object({ ratingsFrom: revision.nullable(), replays: revision, changed: z.boolean() }),
      )
    }

    async battleResultsAfter(afterAt: number, afterId: string, limit: number) {
      return this.read('battle_results_after', [afterAt, afterId, limit], z.array(storedBattleResultSchema))
    }

    async ratingsBefore(from: number, playerIds: readonly string[]) {
      return this.read('ratings_before', [from, [...playerIds]], z.array(standingStepSchema))
    }

    async saveRatingSteps(input: { holder: string; from: number; first: boolean; steps: StandingStep[] }) {
      return this.read('save_rating_steps', [JSON.stringify(input)], z.literal(true))
    }

    async finishStandingsRefresh(input: {
      holder: string
      cursor: number
      seen: number
      results: string
      ratings: string
      replayed: boolean
      replays: number
      changed: boolean
    }) {
      const { holder, cursor, seen, results, ratings, replayed, replays, changed } = input
      return this.read('finish_standings_refresh', [holder, cursor, seen, results, ratings, replayed, replays, changed], z.string())
    }

    async leaderboard(activeSince: number, limit: number) {
      return this.read('leaderboard', [activeSince, limit], leaderboardSchema)
    }

    async playerStandings(userId: string, activeSince: number) {
      return this.read('player_standings', [userId, activeSince], playerStandingsSchema)
    }

    async ratingChanges(tokens: readonly string[]) {
      return this.read('rating_changes', [[...tokens]], ratingChangesSchema)
    }

    async currentStandingsView<K extends StandingsViewQuery['kind']>(
      kind: K,
      query: Omit<Extract<StandingsViewQuery, { kind: NoInfer<K> }>, 'kind'>,
      versions: StandingsVersions,
    ): Promise<z.output<(typeof standingsViews)[K]> | null> {
      return this.read(
        'current_standings_view',
        [versions.results, versions.ratings, JSON.stringify({ kind, ...query })],
        z.nullable(standingsViews[kind]),
      )
    }

    async battleResultsByUser(userId: string) {
      return this.read('battle_results_by_user', [userId], z.array(storedBattleResultSchema))
    }

    async leaderboardExclusions() {
      return this.read('leaderboard_exclusions_held', [], z.array(leaderboardExclusionSchema))
    }

    /** Keeps a battle, or every battle of a player, off the leaderboard; one already kept off keeps who first decided it. */
    async keepOffLeaderboard(kind: LeaderboardExclusion['kind'], subjectId: string, adminId: string) {
      await this.call('keep_off_leaderboard', [kind, subjectId, adminId])
    }

    async putBackOnLeaderboard(kind: LeaderboardExclusion['kind'], subjectId: string) {
      await this.call('put_back_on_leaderboard', [kind, subjectId])
    }

    async leaderboardReviews() {
      return this.read('leaderboard_reviews_held', [], z.array(leaderboardReviewSchema))
    }

    /** Leaves a battle out of the leaderboard check for these reasons, and any it was judged fine for before. */
    async reviewLeaderboardBattle(battleId: string, reasons: readonly string[], adminId: string) {
      await this.call('review_leaderboard_battle', [battleId, [...reasons], adminId])
    }

    async dropLeaderboardReview(battleId: string) {
      await this.call('drop_leaderboard_review', [battleId])
    }

    /** What the leaderboard check judges, narrowed in the database to what could pass one of its thresholds. */
    async leaderboardCheckFacts() {
      return this.read('leaderboard_check_facts', [], leaderboardCheckFactsSchema)
    }
  }
}
