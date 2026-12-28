import {
  eliminationComplete,
  eliminationPairings,
  eliminationPlayers,
  eliminationTable,
  listRepeats,
  remainingSlots,
  type EliminationFixture,
  type ListVariety,
} from '../../../core/leagueElimination'
import { rosterSnapshotOrNull } from '../../../core/commands'
import type { Roster } from '../../../core/battle'
import { battleOutcome } from '../../../core/standings'
import { seededRandom } from '../../../core/swiss'
import type * as schema from '../../../db/schema'
import { type Context, type RowOf, readProcedure, t } from '../runtime'
import {
  eventEntry,
  leagueGameHosts,
  leaguePlayers,
  leagueUnfinished,
  roundPairings,
  type SealedEventEntryRow,
  summariesOf,
  type LeagueRow,
} from '.'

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
  const unfinished = await leagueUnfinished(ctx, league.id, players)
  const table = eliminationTable(players, league.listsEach ?? 0, fixtures)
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
  for (const [at, [aId, bId]] of eliminationPairings(table, fixtures, seededRandom(league.seed)).entries())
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
  return { round, playerIds: eliminationPlayers(table) }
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

/** A choice stays open until both are in, which reveals them together. */
export async function pickLeagueList(
  ctx: Context,
  league: LeagueRow | null,
  { fixture: key, userId, list }: { fixture: string; userId: string; list: number },
) {
  if (league?.publishedAt === undefined || league.listsEach === undefined) return 'missing'
  const { table, pairings } = await eliminationStanding(ctx, league)
  const fixture = pairings.find((pairing) => pairing.key === key)
  if (!fixture || fixture.bId === undefined || (fixture.aId !== userId && fixture.bId !== userId)) return 'missing'
  if (table.some((row) => row.withdrawn && (row.userId === fixture.aId || row.userId === fixture.bId))) return 'missing'
  if (fixture.battleId !== undefined || (fixture.aList !== undefined && fixture.bList !== undefined)) return 'revealed'
  if (!remainingSlots(table.find((row) => row.userId === userId)).includes(list)) return 'eliminated'
  const own = fixture.aId === userId ? { aList: list } : { bList: list }
  const picked = await ctx.db.roundPairings.key.update({ ...fixture, ...own })
  const both = picked.aList !== undefined && picked.bList !== undefined
  return { revealed: both, round: fixture.round, opponentId: fixture.aId === userId ? fixture.bId : fixture.aId }
}

/** The two lists a fixture is played with, in its seat order; null until both are chosen and sealed. */
export async function fixtureEntries(ctx: Context, fixture: PairingRow): Promise<SealedEventEntryRow[] | null> {
  const league = await ctx.db.groupLeagues.id.find(fixture.eventId)
  const group = league && (await ctx.db.groups.id.find(league.groupId))
  if (!group || fixture.bId === undefined || fixture.aList === undefined || fixture.bList === undefined) return null
  const hosts = await leagueGameHosts(ctx, group, league.id)
  const entries = []
  for (const [userId, slot] of [
    [fixture.aId, fixture.aList],
    [fixture.bId, fixture.bList],
  ] as const) {
    const host = hosts.find(({ game }) => game.leagueSlot === slot)
    const entry = host && (await eventEntry(ctx, host.event.id, userId))
    if (entry?.rosterSnapshot === undefined) return null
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
