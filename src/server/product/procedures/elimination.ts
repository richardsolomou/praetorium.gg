import {
  eliminationComplete,
  eliminationFixtureWaits,
  eliminationPairings,
  eliminationPlayers,
  eliminationTable,
  listRepeats,
  remainingSlots,
  standingPicks,
  type EliminationFixture,
  type ListVariety,
} from '../../../core/leagueElimination'
import { rosterSnapshotOrNull } from '../../../core/commands'
import type { Roster } from '../../../core/battle'
import { battleOutcome } from '../../../core/standings'
import { seededRandom } from '../../../core/seededRandom'
import type * as schema from '../../../db/schema'
import { type Context, type RowOf, readProcedure, t } from '../runtime'
import { eventEntry, leagueGameHosts, leaguePlayers, roundPairings, type SealedEventEntryRow, summariesOf, type LeagueRow } from '.'

type PairingRow = RowOf<typeof schema.roundPairings>

/** Folds who has which list left from the league's finished battles, so a corrected or deleted result is followed at once. */
export async function eliminationStanding(ctx: Context, league: LeagueRow) {
  const [players, pairings] = await Promise.all([leaguePlayers(ctx, league.id), roundPairings(ctx, league.id)])
  const summaries = await summariesOf(
    ctx,
    pairings.flatMap((pairing) => pairing.battleId ?? []),
  )
  const outcome = ({ aId, battleId }: PairingRow): EliminationFixture['outcome'] => {
    const digest = battleId === undefined ? undefined : summaries.get(battleId)?.digest
    if (digest?.status !== 'finished') return null
    const battle = {
      playerIds: digest.seats.map((seat) => seat.id),
      sides: digest.seats.map((seat) => seat.side),
      scores: digest.seats.map((seat) => seat.score),
      result: digest.result,
    }
    const result = battleOutcome(battle, battle.sides[battle.playerIds.indexOf(aId)] ?? 0)
    return result === 'won' ? 'a' : result === 'lost' ? 'b' : 'draw'
  }
  const fixtures = pairings.map((pairing) => ({
    round: pairing.round,
    aId: pairing.aId,
    bId: pairing.bId ?? null,
    lists: pairing.aList === undefined || pairing.bList === undefined ? null : ([pairing.aList, pairing.bList] as const),
    outcome: outcome(pairing),
  }))
  const table = eliminationTable(players, league.listsEach ?? 0, fixtures)
  const unfinished = pairings.some((pairing, at) =>
    eliminationFixtureWaits(table, {
      aId: pairing.aId,
      bId: pairing.bId ?? null,
      started: pairing.battleId !== undefined,
      finished: fixtures[at]!.outcome !== null,
    }),
  )
  return { table, pairings, fixtures, unfinished, complete: eliminationComplete(table, pairings, unfinished) }
}

/** Pairs the next round; a player down to one list has nothing to choose, so it is chosen for them. */
export async function pairEliminationRound(ctx: Context, league: LeagueRow) {
  const { table, pairings, fixtures } = await eliminationStanding(ctx, league)
  const round = Math.max(0, ...pairings.map((pairing) => pairing.round)) + 1
  const only = (userId: string) => {
    const slots = remainingSlots(table.find((row) => row.userId === userId))
    return slots.length === 1 ? slots[0] : undefined
  }
  const readyIds: string[] = []
  for (const [at, [aId, bId]] of eliminationPairings(table, fixtures, seededRandom(league.seed)).entries()) {
    if (bId !== null && only(aId) !== undefined && only(bId) !== undefined) readyIds.push(aId, bId)
    await ctx.db.roundPairings.insert({
      key: JSON.stringify([league.id, round, at + 1]),
      eventId: league.id,
      round,
      table: at + 1,
      aId,
      bId: bId ?? undefined,
      aList: bId === null ? undefined : only(aId),
      bList: bId === null ? undefined : only(bId),
    })
  }
  return { round, playerIds: eliminationPlayers(table), readyIds }
}

export async function startEliminationRound(ctx: Context, league: LeagueRow | null, round: number) {
  if (league?.publishedAt === undefined || league.listsEach === undefined) return 'missing'
  const { pairings, unfinished, complete } = await eliminationStanding(ctx, league)
  // Named by the round the organizer's page offered, so a second press never pairs another.
  if (round !== Math.max(0, ...pairings.map((pairing) => pairing.round)) + 1) return 'stale'
  if (unfinished) return 'unfinished'
  if (complete) return 'complete'
  return pairEliminationRound(ctx, league)
}

/**
 * A choice stays open until both are in, which reveals them together. Somebody standing in for a player never replaces a choice they
 * have made themselves, and never plays them, or an opponent could pick what they face.
 */
export async function pickLeagueList(
  ctx: Context,
  league: LeagueRow | null,
  { fixture: key, userId, actorId, list }: { fixture: string; userId: string; actorId: string; list: number },
) {
  if (league?.publishedAt === undefined || league.listsEach === undefined) return 'missing'
  const { table, pairings } = await eliminationStanding(ctx, league)
  const fixture = pairings.find((pairing) => pairing.key === key)
  if (!fixture || fixture.bId === undefined || (fixture.aId !== userId && fixture.bId !== userId)) return 'missing'
  const waits = { aId: fixture.aId, bId: fixture.bId, started: fixture.battleId !== undefined, finished: false }
  if (!eliminationFixtureWaits(table, waits)) return 'missing'
  const [aList, bList] = standingPicks(table, waits, [fixture.aList ?? null, fixture.bList ?? null])
  if (waits.started || (aList !== null && bList !== null)) return 'revealed'
  const first = fixture.aId === userId
  if (actorId !== userId && actorId === (first ? fixture.bId : fixture.aId)) return 'forbidden'
  if (actorId !== userId && (first ? aList : bList) !== null) return 'chosen'
  if (!remainingSlots(table.find((row) => row.userId === userId)).includes(list)) return 'eliminated'
  // A list an organizer sent back can't be brought, and choosing it would show the other player's for nothing.
  if (!(await sealedLeagueList(ctx, league, userId, list))) return 'unsealed'
  const [otherId, other] = first ? [fixture.bId, bList] : [fixture.aId, aList]
  if (other !== null && !(await sealedLeagueList(ctx, league, otherId, other!))) return 'replacing'
  const picks = first ? { aList: list, bList: bList ?? undefined } : { aList: aList ?? undefined, bList: list }
  await ctx.db.roundPairings.key.update({ ...fixture, ...picks })
  const revealed = picks.aList !== undefined && picks.bList !== undefined
  return { revealed, round: fixture.round, opponentId: first ? fixture.bId : fixture.aId }
}

/** A player's entry for one of their lists, while it is sealed. */
async function sealedLeagueList(ctx: Context, league: LeagueRow, userId: string, slot: number) {
  const group = await ctx.db.groups.id.find(league.groupId)
  const host = group && (await leagueGameHosts(ctx, group, league.id)).find(({ game }) => game.leagueSlot === slot)
  const entry = host && (await eventEntry(ctx, host.event.id, userId))
  return entry?.rosterSnapshot === undefined ? null : entry
}

/** The two lists a fixture is played with, in its seat order; null until both are chosen, still in the league and sealed. */
export async function fixtureEntries(ctx: Context, fixture: PairingRow): Promise<SealedEventEntryRow[] | null> {
  const league = await ctx.db.groupLeagues.id.find(fixture.eventId)
  if (!league || fixture.bId === undefined) return null
  const { table } = await eliminationStanding(ctx, league)
  const players = { aId: fixture.aId, bId: fixture.bId }
  const picks = standingPicks(table, players, [fixture.aList ?? null, fixture.bList ?? null])
  const entries = []
  for (const [at, userId] of [fixture.aId, fixture.bId].entries()) {
    const entry = picks[at] === null ? null : await sealedLeagueList(ctx, league, userId, picks[at]!)
    if (!entry) return null
    entries.push(entry)
  }
  return entries
}

/** `lists` is null until both are chosen and sealed; the whole answer is null for a fixture that isn't a list elimination one. */
export const eliminationFixtureLists = readProcedure({ key: t.string() }, async (tx, { key }) => {
  const fixture = await tx.db.roundPairings.key.find(key)
  const league = fixture && (await tx.db.groupLeagues.id.find(fixture.eventId))
  if (!league || league.listsEach === undefined) return null
  const entries = await fixtureEntries(tx, fixture)
  return { lists: entries && entries.map((entry) => ({ userId: entry.userId, snapshot: entry.rosterSnapshot! })) }
})

/** What the list shares with another its player has sealed for the league, where the league asks for different ones. */
export async function repeatedLeagueList(ctx: Context, leagueId: string, eventId: string, userId: string, list: Roster) {
  const league = await ctx.db.groupLeagues.id.find(leagueId)
  if (league?.listsEach === undefined) return null
  const others = (await ctx.db.hiddenListGames.groupId.filter(league.groupId)).filter(
    (game) => game.leagueId === leagueId && game.eventId !== eventId,
  )
  for (const game of others) {
    const other = await eventEntry(ctx, game.eventId, userId)
    const repeats = listRepeats(league.listVariety as ListVariety, list.built, [rosterSnapshotOrNull(other?.rosterSnapshot)?.built])
    if (repeats) return { repeats, name: other?.rosterName ?? '' }
  }
  return null
}
