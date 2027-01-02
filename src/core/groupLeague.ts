import type { BattleStatus } from './battleLimits'
import { seededRandom, shuffle } from './seededRandom'

/**
 * One round robin among members who joined before publishing, scored by `leagueStandings`; a bye scores nothing, since every
 * player has one.
 */

/** Where a group's fixtures are on its page, for a link that is about them rather than the group. */
export const FIXTURES_HASH = 'fixtures'

export const groupFixturesPath = (groupToken: string) => `/groups/${encodeURIComponent(groupToken)}#${FIXTURES_HASH}`

export const GROUP_LEAGUE_PLAYERS_MIN = 3
/** Keeps every fixture's battle within one page of the battle feed: 32 players play 496 games. */
export const GROUP_LEAGUE_PLAYERS_MAX = 32

/** Any unsigned 32-bit integer. */
export const GROUP_LEAGUE_SEED_MAX = 0xffff_ffff

/**
 * The circle method over a seeded shuffle, so the players' input order does not matter; an odd number gives one bye a
 * round, listed last.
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

/** A finished battle always counts; otherwise a fixture with a player who has left is void, a bye included. */
export function leagueFixtureStatus(
  fixture: { aId: string; bId: string | null; battle: { status: BattleStatus } | null },
  stillPlaying: (userId: string) => boolean,
): LeagueFixtureStatus {
  if (fixture.battle?.status === 'finished') return 'finished'
  if (!stillPlaying(fixture.aId) || (fixture.bId !== null && !stillPlaying(fixture.bId))) return 'void'
  if (fixture.bId === null) return 'bye'
  return fixture.battle ? 'playing' : 'open'
}

export function leagueFixtureUnfinished(status: LeagueFixtureStatus) {
  return status === 'open' || status === 'playing'
}

/** How long a complete league stays up before it goes to its group's history: time to read the result, or reopen a slip. */
export const LEAGUE_SETTLES_MS = 24 * 60 * 60_000

/** Lets a league read as complete without storing it. */
export function leagueComplete(fixtures: readonly { status: LeagueFixtureStatus }[]) {
  return fixtures.length > 0 && !fixtures.some((fixture) => leagueFixtureUnfinished(fixture.status))
}

/** A dead heat on every tiebreak is shared, and nobody wins a table without a result. */
export function leagueWinners(table: readonly { userId: string; played: number; points: number; vp: number; schedule: number }[]) {
  const [top] = table
  if (!top || (!top.played && !top.points)) return []
  return table.filter((row) => row.points === top.points && row.vp === top.vp && row.schedule === top.schedule).map((row) => row.userId)
}

export function leagueFixtureOverdue(status: LeagueFixtureStatus, deadline: number | null, now: number) {
  return deadline !== null && now >= deadline && leagueFixtureUnfinished(status)
}

/**
 * `order` lists every round once by its current number; a started round keeps its place and no other moves past it, so
 * nothing already played changes round.
 */
export function leagueRoundOrderHolds(rounds: number, started: ReadonlySet<number>, order: readonly number[]) {
  if (order.length !== rounds || new Set(order).size !== rounds || order.some((round) => round < 1 || round > rounds)) return false
  // Which stretch between started rounds a place falls in; a round may only move within its own.
  const stretch = (place: number) => [...started].filter((round) => round < place).length
  return order.every((round, at) => (started.has(round) ? round === at + 1 : stretch(round) === stretch(at + 1)))
}

export const LEAGUE_DEADLINE_REMINDER_MS = 24 * 60 * 60 * 1000

/** A moved deadline is a new one, so it gets its own reminder. */
export function leagueDeadlineReminderDue(deadline: number | null, remindedFor: number | null, now: number) {
  return deadline !== null && deadline !== remindedFor && now < deadline && now >= deadline - LEAGUE_DEADLINE_REMINDER_MS
}
