import { describe, expect, it } from 'vitest'
import { handScored, leaderboardChecks, oneSided, quickClimb, shortGame } from './leaderboardCheck'
import type { StandingBattle } from './standings'

const MINUTE = 60_000
const DAY = 86_400_000

/** A one-on-one battle between Ann and Bea that `winner` won, or a draw. */
const duel = (at: number, winner: 'ann' | 'bea' | null): StandingBattle & { battleId: string } => ({
  battleId: `duel-${at}`,
  status: 'finished',
  // Seats swap from game to game, as either player may open a battle.
  playerIds: at % 2 ? ['ann', 'bea'] : ['bea', 'ann'],
  players: ['', ''],
  sides: [0, 1],
  scores: (at % 2 ? ['ann', 'bea'] : ['bea', 'ann']).map((id) => (id === winner ? 80 : 40 + (winner ? 0 : 1))),
  factions: [null, null],
  result: { concededBy: null },
  lastActivity: at,
})
const duels = (...winners: ('ann' | 'bea' | null)[]) => winners.map((winner, at) => duel(at, winner))

describe('the leaderboard check', () => {
  it('notices many points entered by hand, and not an opening round’s', () => {
    expect(handScored(60)?.hint).toEqual({ kind: 'hand-scored', points: 60 })
    expect(handScored(10)).toBeNull()
    expect(handScored(null)).toBeNull()
  })

  it('notices a game over in minutes, and not an evening’s or one never tracked here', () => {
    expect(shortGame(4 * MINUTE)?.hint).toEqual({ kind: 'short-game', minutes: 4 })
    expect(shortGame(150 * MINUTE)).toBeNull()
    expect(shortGame(null)).toBeNull()
  })

  it('notices two players meeting again and again with one winner, and not rivals who trade wins', () => {
    expect(oneSided(duels('ann', 'ann', 'ann', 'ann', 'ann', 'ann'))?.hint).toEqual({
      kind: 'one-sided',
      winnerId: 'ann',
      loserId: 'bea',
      battles: 6,
    })
    expect(oneSided(duels('ann', 'ann', 'bea', 'ann', 'ann', 'ann'))).toBeNull()
    expect(oneSided(duels('ann', 'ann', null, 'ann', 'ann', 'ann'))).toBeNull()
    expect(oneSided(duels('ann', 'ann'))).toBeNull()
  })

  it('notices a new account climbing on one opponent, and not one who met many people or took months', () => {
    const climb = (others: string[], gap: number) =>
      quickClimb({
        playerId: 'ann',
        joinedAt: 0,
        battles: others.map((other, at) => ({ battleId: `b${at}`, at: (at + 1) * gap, rating: 1_050 + at * 50, others: [other] })),
      })
    expect(climb(['bea', 'bea', 'bea', 'bea'], DAY)?.hint).toEqual({
      kind: 'quick-climb',
      playerId: 'ann',
      rating: 1_200,
      days: 4,
      opponents: 1,
    })
    expect(climb(['bea', 'cat', 'dee', 'eve'], DAY)).toBeNull()
    expect(climb(['bea', 'bea', 'bea', 'bea'], 25 * DAY)).toBeNull()
  })

  it('lists a battle once with every reason, the most suspicious first', () => {
    const battle = (battleId: string, finishedAt: number, handPoints: number | null, playedMs: number | null) => ({
      battleId,
      finishedAt,
      handPoints,
      playedMs,
    })
    const checks = leaderboardChecks({
      battles: [battle('by-hand', 3, 50, 180 * MINUTE), battle('both', 1, 50, 5 * MINUTE)],
      pairs: [duels('ann', 'bea', 'ann', 'ann', 'ann')],
      climbers: [],
    })
    expect(checks.map(({ battleId, hints }) => [battleId, hints.map((hint) => hint.kind)])).toEqual([
      ['both', ['hand-scored', 'short-game']],
      ['by-hand', ['hand-scored']],
    ])
  })
})
