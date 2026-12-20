import type { BattleStatus } from './battle'
import { seededRandom, shuffle } from './swiss'

/**
 * A group league: one round robin of one-on-one games among the members who joined it before it was published. Results
 * score as Swiss does, so `swissStandings` ranks the table; a bye scores nothing, since every player has one.
 */

export const GROUP_LEAGUE_PLAYERS_MIN = 3
/** Keeps every fixture's battle within one page of the battle feed: 32 players play 496 games. */
export const GROUP_LEAGUE_PLAYERS_MAX = 32

/** A draw's seed: any unsigned 32-bit integer. */
export const GROUP_LEAGUE_SEED_MAX = 0xffff_ffff

/**
 * Every round's tables, by the circle method over the players in an order the seed shuffles. Each pair meets once;
 * with an odd number, one player per round has a bye, which is listed last. The players' order does not matter.
 */
export function leagueDraw(players: readonly string[], seed: number): [string, string | null][][] {
  const order: (string | null)[] = shuffle(players.toSorted(), seededRandom(seed))
  if (order.length % 2) order.push(null)
  const rounds: [string, string | null][][] = []
  for (let round = 1; round < order.length; round++) {
    const tables: [string, string | null][] = []
    let bye: string | null = null
    for (let index = 0; index < order.length / 2; index++) {
      const one = order[index]!
      const other = order[order.length - 1 - index]!
      if (one === null || other === null) bye = one ?? other
      else tables.push([one, other])
    }
    rounds.push(bye === null ? tables : [...tables, [bye, null]])
    // The first place stays put while everyone else moves one seat round.
    order.splice(1, 0, order.pop()!)
  }
  return rounds
}

type LeagueFixtureStatus = 'bye' | 'void' | 'open' | 'playing' | 'finished'

/**
 * Where a fixture stands. A finished battle always counts. Otherwise a fixture with a player who has left the league is
 * void, a bye included, and nobody plays it.
 */
export function leagueFixtureStatus(
  fixture: { aId: string; bId: string | null; battle: { status: BattleStatus } | null },
  stillPlaying: (userId: string) => boolean,
): LeagueFixtureStatus {
  if (fixture.battle?.status === 'finished') return 'finished'
  if (!stillPlaying(fixture.aId) || (fixture.bId !== null && !stillPlaying(fixture.bId))) return 'void'
  if (fixture.bId === null) return 'bye'
  return fixture.battle ? 'playing' : 'open'
}

/** A game its two players still have to finish. */
export function leagueFixtureUnfinished(status: LeagueFixtureStatus) {
  return status === 'open' || status === 'playing'
}

/** Every fixture is finished, void or a bye, so the table is final: a league reads as complete without storing it. */
export function leagueComplete(fixtures: readonly { status: LeagueFixtureStatus }[]) {
  return fixtures.length > 0 && !fixtures.some((fixture) => leagueFixtureUnfinished(fixture.status))
}

/**
 * Who tops a league table: the first row and anyone level with it on every tiebreak, so a dead heat is shared. Nobody
 * wins a table without a result.
 */
export function leagueWinners(table: readonly { userId: string; played: number; points: number; vp: number; schedule: number }[]) {
  const [top] = table
  if (!top || (!top.played && !top.points)) return []
  return table.filter((row) => row.points === top.points && row.vp === top.vp && row.schedule === top.schedule).map((row) => row.userId)
}

/** A game still to finish once its round's deadline has passed. */
export function leagueFixtureOverdue(status: LeagueFixtureStatus, deadline: number | null, now: number) {
  return deadline !== null && now >= deadline && leagueFixtureUnfinished(status)
}

/**
 * Whether an organizer's new round order for a published league holds: `order` lists every round once, by its current
 * number, in its new place. A round with a game started or scored keeps its place, and no other round moves past it, so
 * nothing already played changes round.
 */
export function leagueRoundOrderHolds(rounds: number, started: ReadonlySet<number>, order: readonly number[]) {
  if (order.length !== rounds || new Set(order).size !== rounds || order.some((round) => round < 1 || round > rounds)) return false
  // Which stretch between started rounds a place falls in; a round may only move within its own.
  const stretch = (place: number) => [...started].filter((round) => round < place).length
  return order.every((round, at) => (started.has(round) ? round === at + 1 : stretch(round) === stretch(at + 1)))
}

/** How long before a round's deadline its players with a game still to finish are reminded. */
export const LEAGUE_DEADLINE_REMINDER_MS = 24 * 60 * 60 * 1000

/**
 * Whether a round's deadline reminder is due: the deadline is less than a day away, and no reminder went out for it. A
 * moved deadline is a new one, so it gets its own reminder.
 */
export function leagueDeadlineReminderDue(deadline: number | null, remindedFor: number | null, now: number) {
  return deadline !== null && deadline !== remindedFor && now < deadline && now >= deadline - LEAGUE_DEADLINE_REMINDER_MS
}
