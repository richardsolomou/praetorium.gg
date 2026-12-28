import { compareText } from './text'

/** A finished battle. */
export type LeagueMatch = {
  a: string
  b: string
  outcome: 'a' | 'b' | 'draw'
  vp: readonly [number, number]
}

type LeagueStanding = {
  userId: string
  played: number
  won: number
  drawn: number
  lost: number
  points: number
  vp: number
  /** Match points of every opponent faced. */
  schedule: number
}

const WIN = 3
const DRAW = 1

/** Ties on match points break on victory points, then strength of schedule. */
export function leagueStandings(players: readonly string[], matches: readonly LeagueMatch[]): LeagueStanding[] {
  const rows = new Map(
    players.map((userId): [string, LeagueStanding] => [
      userId,
      { userId, played: 0, won: 0, drawn: 0, lost: 0, points: 0, vp: 0, schedule: 0 },
    ]),
  )
  const opponents = new Map<string, string[]>()
  for (const match of matches) {
    for (const [side, userId, opponentId] of [
      ['a', match.a, match.b],
      ['b', match.b, match.a],
    ] as const) {
      const row = rows.get(userId)
      if (!row) continue
      row.played += 1
      row.vp += side === 'a' ? match.vp[0] : match.vp[1]
      if (match.outcome === 'draw') {
        row.drawn += 1
        row.points += DRAW
      } else if (match.outcome === side) {
        row.won += 1
        row.points += WIN
      } else row.lost += 1
      opponents.set(userId, [...(opponents.get(userId) ?? []), opponentId])
    }
  }
  for (const row of rows.values())
    row.schedule = (opponents.get(row.userId) ?? []).reduce((sum, id) => sum + (rows.get(id)?.points ?? 0), 0)
  return [...rows.values()].toSorted(
    (one, other) =>
      other.points - one.points || other.vp - one.vp || other.schedule - one.schedule || compareText(one.userId, other.userId),
  )
}
