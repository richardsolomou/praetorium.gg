import { and, eq, exists, gte, lt, notExists, or, sql } from 'drizzle-orm'
import { z } from 'zod'
import { HAND_POINTS, NEW_ACCOUNT_MS, ONE_SIDED_BATTLES, QUICK_CLIMB_RATING, SHORT_GAME_MS } from '../../../core/leaderboardCheck'
import { battleImports, battleResults, ratingSteps } from '../../../db/schema'
import { SenderError, t, type Context, procedure, readProcedure } from '../runtime'
import { battleCards, nowMs, recheckAchievements, replayRatingsFrom, signalBattle, touchAdmin, touchPublic, validId } from '.'

const exclusionKind = z.enum(['battle', 'player'])
type ExclusionKind = z.infer<typeof exclusionKind>

export const exclusionKey = (kind: ExclusionKind, subjectId: string) => JSON.stringify([kind, subjectId])

/** Whether an administrator keeps this battle, or one of the players seated in it, off the leaderboard. */
export async function battleOffLeaderboard(ctx: Context, battleId: string, seated: readonly string[]) {
  const keys = [exclusionKey('battle', battleId), ...seated.map((id) => exclusionKey('player', id))]
  return (await ctx.db.leaderboardExclusions.key.filterAny(keys)).length > 0
}

export const leaderboardExclusionsHeld = readProcedure({}, async (tx) => await tx.db.leaderboardExclusions.iter())

/**
 * What is kept off the leaderboard changed: ratings replay from the first battle it touches, and its players' medals,
 * which count the battles the leaderboard does, are checked again.
 */
async function rankedBattlesChanged(ctx: Context, kind: ExclusionKind, subjectId: string) {
  const battleIds = kind === 'battle' ? [subjectId] : (await ctx.db.battleUsers.userId.filter(subjectId)).map((seat) => seat.battleId)
  const results = await ctx.db.battleResults.battleId.filterAny(battleIds)
  // A battle without a stored result has moved no rating yet, and asks for its own replay once it does.
  const [first] = results.map((row) => row.finishedAt).sort((one, other) => (one < other ? -1 : one > other ? 1 : 0))
  if (first !== undefined) await replayRatingsFrom(ctx, first)
  const seats = await ctx.db.battleUsers.battleId.filterAny(results.map((row) => row.battleId))
  for (const userId of new Set(seats.map((seat) => seat.userId))) await recheckAchievements(ctx, userId, true)
  // An open battle page shows whether it counts.
  for (const battleId of battleIds) signalBattle(ctx, battleId, 'log')
  await touchPublic(ctx, 'standings')
  touchAdmin(ctx)
}

function exclusionInput(input: { kind: string; subjectId: string }) {
  const kind = exclusionKind.safeParse(input.kind)
  if (!kind.success || !validId(input.subjectId)) throw new SenderError('Invalid leaderboard exclusion')
  return { kind: kind.data, subjectId: input.subjectId }
}

export const keepOffLeaderboard = procedure({ kind: t.string(), subjectId: t.string(), adminId: t.string() }, async (tx, input) => {
  const { kind, subjectId } = exclusionInput(input)
  const key = exclusionKey(kind, subjectId)
  if (await tx.db.leaderboardExclusions.key.find(key)) return
  await tx.db.leaderboardExclusions.insert({ key, kind, subjectId, excludedBy: input.adminId, excludedAt: nowMs(tx) })
  await rankedBattlesChanged(tx, kind, subjectId)
})

export const putBackOnLeaderboard = procedure({ kind: t.string(), subjectId: t.string() }, async (tx, input) => {
  const { kind, subjectId } = exclusionInput(input)
  if (await tx.db.leaderboardExclusions.key.delete(exclusionKey(kind, subjectId))) await rankedBattlesChanged(tx, kind, subjectId)
})

export const leaderboardReviewsHeld = readProcedure({}, async (tx) => await tx.db.leaderboardReviews.iter())

/** Judged fine again for another reason, a battle keeps the reasons it was judged for before. */
export const reviewLeaderboardBattle = procedure(
  { battleId: t.string(), reasons: t.array(t.string()), adminId: t.string() },
  async (tx, { battleId, reasons, adminId }) => {
    if (!(await tx.db.battles.id.find(battleId))) throw new SenderError('Battle unavailable')
    const known = await tx.db.leaderboardReviews.battleId.find(battleId)
    const row = {
      battleId,
      reasons: [...new Set([...(known?.reasons ?? []), ...reasons])],
      reviewedBy: adminId,
      reviewedAt: nowMs(tx),
    }
    if (known) await tx.db.leaderboardReviews.battleId.update(row)
    else await tx.db.leaderboardReviews.insert(row)
    touchAdmin(tx)
  },
)

export const dropLeaderboardReview = procedure({ battleId: t.string() }, async (tx, { battleId }) => {
  if (await tx.db.leaderboardReviews.battleId.delete(battleId)) touchAdmin(tx)
})

/** Battles as a list reads them, by ID, skipping deleted ones. */
export const battleCardsForOperator = readProcedure({ battleIds: t.array(t.string()) }, async (tx, { battleIds }) => {
  if (battleIds.length > 500) throw new SenderError('Too many battles')
  return await battleCards(tx, battleIds)
})

/**
 * What the leaderboard check judges. Every query starts from the battles that moved an overall rating, which are the
 * ones the leaderboard counts, and keeps only what could pass a threshold, so no log is read and few results are.
 */
export const leaderboardCheckFacts = readProcedure({}, async (tx) => {
  const [battles, pairRows, climbRows] = await Promise.all([
    tx.sql
      .select({
        battleId: battleResults.battleId,
        finishedAt: battleResults.finishedAt,
        handPoints: battleResults.handPoints,
        playedMs: battleResults.playedMs,
      })
      .from(battleResults)
      .where(
        and(
          or(gte(battleResults.handPoints, HAND_POINTS), lt(battleResults.playedMs, BigInt(SHORT_GAME_MS))),
          exists(
            tx.sql
              .select({ one: sql`1` })
              .from(ratingSteps)
              .where(and(eq(ratingSteps.battleId, battleResults.battleId), eq(ratingSteps.table, ''))),
          ),
          // An imported battle's times are the other tracker's, which says nothing about how long the game took.
          notExists(
            tx.sql
              .select({ one: sql`1` })
              .from(battleImports)
              .where(eq(battleImports.battleId, battleResults.battleId)),
          ),
        ),
      ),
    tx.sql.execute<{ one: string; other: string; battleId: string; finishedAt: string; result: string }>(sql`
      with duels as (
        select battle_id, min(player_id) as one, max(player_id) as other
        from rating_steps where "table" = '' group by battle_id having count(*) = 2
      ), rivals as (
        select one, other from duels group by one, other having count(*) >= ${ONE_SIDED_BATTLES}
      )
      select duels.one, duels.other, results.battle_id as "battleId", results.finished_at as "finishedAt", results.result
      from rivals join duels using (one, other) join battle_results results on results.battle_id = duels.battle_id`),
    tx.sql.execute<{ playerId: string; joinedAt: string; battleId: string; at: string; rating: number; others: string[] }>(sql`
      with joined as (
        select id, (extract(epoch from "createdAt") * 1000)::bigint as at from "user"
      ), early as (
        select steps.player_id, joined.at as joined_at, steps.battle_id, steps.finished_at, steps.rating
        from joined join rating_steps steps on steps.player_id = joined.id
        where steps."table" = '' and steps.finished_at between joined.at and joined.at + ${NEW_ACCOUNT_MS}
      ), climbers as (
        select player_id from early group by player_id having max(rating) >= ${QUICK_CLIMB_RATING}
      )
      select early.player_id as "playerId", early.joined_at as "joinedAt", early.battle_id as "battleId",
        early.finished_at as "at", early.rating,
        array(
          select others.player_id from rating_steps others
          where others.battle_id = early.battle_id and others."table" = '' and others.player_id <> early.player_id
        ) as others
      from climbers join early using (player_id)`),
  ])
  const pairs = new Map<string, { battleId: string; finishedAt: number; result: string }[]>()
  for (const { one, other, battleId, finishedAt, result } of pairRows) {
    const key = JSON.stringify([one, other])
    pairs.set(key, [...(pairs.get(key) ?? []), { battleId, finishedAt: Number(finishedAt), result }])
  }
  const climbers = new Map<
    string,
    { playerId: string; joinedAt: number; battles: { battleId: string; at: number; rating: number; others: string[] }[] }
  >()
  for (const { playerId, joinedAt, battleId, at, rating, others } of climbRows) {
    const climber = climbers.get(playerId) ?? { playerId, joinedAt: Number(joinedAt), battles: [] }
    climber.battles.push({ battleId, at: Number(at), rating, others })
    climbers.set(playerId, climber)
  }
  return { battles, pairs: [...pairs.values()], climbers: [...climbers.values()] }
})
