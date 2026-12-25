import { compareText } from './text'

/**
 * A win is 3 match points, a draw 1 and a bye a win with no victory points; ties break on victory points, then strength of
 * schedule, or the other way round where the organizer says. A dropped player keeps their results but is never paired
 * again.
 */

/** `b` is null for a bye; `outcome` is null until the battle finishes. */
export type SwissMatch = {
  round: number
  a: string
  b: string | null
  outcome: 'a' | 'b' | 'draw' | null
  vp: readonly [number, number]
}

/** `unavailable` when the read of the event's battles left it out; only a finished table has an outcome. */
export type SwissTable = Omit<SwissMatch, 'outcome'> & { table: number } & (
    | { status: 'finished'; outcome: 'a' | 'b' | 'draw' }
    | { status: 'playing' | 'setup' | 'not-started' | 'unavailable'; outcome: null }
  )

type SwissRow = {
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

/** More rounds than this would outlast any event a group runs in a day or a weekend. */
export const SWISS_ROUNDS_MAX = 12
const SWISS_WIN = 3
const SWISS_DRAW = 1

export function swissStandings(
  players: readonly string[],
  matches: readonly SwissMatch[],
  dropped: ReadonlySet<string> = new Set(),
  scheduleFirst = false,
): SwissRow[] {
  const rows = new Map(
    players.map((userId): [string, SwissRow] => [userId, { userId, played: 0, won: 0, drawn: 0, lost: 0, points: 0, vp: 0, schedule: 0 }]),
  )
  const opponents = new Map<string, string[]>()
  for (const match of withForfeits(matches, dropped)) {
    if (match.b === null) {
      const row = rows.get(match.a)
      if (row) {
        row.won += 1
        row.points += SWISS_WIN
      }
      continue
    }
    if (match.outcome === null) continue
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
        row.points += SWISS_DRAW
      } else if (match.outcome === side) {
        row.won += 1
        row.points += SWISS_WIN
      } else row.lost += 1
      opponents.set(userId, [...(opponents.get(userId) ?? []), opponentId])
    }
  }
  for (const row of rows.values())
    row.schedule = (opponents.get(row.userId) ?? []).reduce((sum, id) => sum + (rows.get(id)?.points ?? 0), 0)
  return [...rows.values()].toSorted(
    (one, other) =>
      other.points - one.points ||
      (scheduleFirst ? other.schedule - one.schedule || other.vp - one.vp : other.vp - one.vp || other.schedule - one.schedule) ||
      compareText(one.userId, other.userId),
  )
}

/**
 * The other player, or nobody when both left; null when no drop settles the table, as a finished result stands whoever
 * drops later.
 */
export function swissForfeit(match: Pick<SwissMatch, 'a' | 'b' | 'outcome'>, dropped: ReadonlySet<string>): { to: string | null } | null {
  if (match.b === null || match.outcome !== null) return null
  const [aLeft, bLeft] = [dropped.has(match.a), dropped.has(match.b)]
  if (!aLeft && !bLeft) return null
  return { to: aLeft && bLeft ? null : aLeft ? match.b : match.a }
}

/** One both left counts for neither. */
function withForfeits(matches: readonly SwissMatch[], dropped: ReadonlySet<string>): SwissMatch[] {
  return matches.map((match) => {
    const to = swissForfeit(match, dropped)?.to
    return to ? { ...match, a: to, b: null, vp: [0, 0] } : match
  })
}

/** The same whichever order the two are named in. */
const pairKey = (one: string, other: string) => (one < other ? `${one}|${other}` : `${other}|${one}`)

/**
 * Random for the first round, then down the standings with as few rematches as possible, the lowest-placed player without a
 * bye sitting out an odd round; `players` includes dropped ones, whose results still count toward opponents' schedules.
 */
export function swissPairings(
  players: readonly string[],
  matches: readonly SwissMatch[],
  random: () => number,
  dropped: ReadonlySet<string> = new Set(),
): [string, string | null][] {
  const round = Math.max(0, ...matches.map((match) => match.round)) + 1
  const order = (
    round === 1
      ? shuffle(players, random)
      : swissStandings(players, matches, dropped)
          .map((row) => row.userId)
          .filter((id) => players.includes(id))
  ).filter((id) => !dropped.has(id))
  const byes = new Set(
    withForfeits(matches, dropped)
      .filter((match) => match.b === null)
      .map((match) => match.a),
  )
  let bye: string | null = null
  if (order.length % 2) {
    bye = order.findLast((id) => !byes.has(id)) ?? order.at(-1)!
    order.splice(order.indexOf(bye), 1)
  }
  const met = new Set(matches.flatMap((match) => (match.b === null ? [] : [pairKey(match.a, match.b)])))
  let pairs: [string, string][] | null = null
  for (let allowed = 0; !pairs; allowed++) pairs = pairWithRematches(order, met, allowed)
  return [...pairs, ...(bye ? [[bye, null] as [string, null]] : [])]
}

/** A small field forces these once every fresh pairing is used up. */
export function rematches<T extends { round: number; aId: string; bId: string | null }>(pairings: readonly T[]): Set<T> {
  const firstMet = new Map<string, number>()
  for (const pairing of pairings) {
    if (pairing.bId === null) continue
    const key = pairKey(pairing.aId, pairing.bId)
    firstMet.set(key, Math.min(firstMet.get(key) ?? pairing.round, pairing.round))
  }
  return new Set(pairings.filter((pairing) => pairing.bId !== null && firstMet.get(pairKey(pairing.aId, pairing.bId))! < pairing.round))
}

/**
 * A later round was paired on the result, so only organizers may correct it, which changes the standings but never a round
 * already paired.
 */
export function swissResultLocked(table: { isOrganizer: boolean; battleRound: number; latestPairedRound: number }) {
  return !table.isOrganizer && table.battleRound < table.latestPairedRound
}

/** Backs up a step whenever the rest cannot fit within `allowed` repeat tables. */
function pairWithRematches(order: readonly string[], met: ReadonlySet<string>, allowed: number): [string, string][] | null {
  const [first, ...rest] = order
  if (first === undefined) return []
  for (const opponent of rest) {
    const left = allowed - Number(met.has(pairKey(first, opponent)))
    if (left < 0) continue
    const tail = pairWithRematches(
      rest.filter((id) => id !== opponent),
      met,
      left,
    )
    if (tail) return [[first, opponent], ...tail]
  }
  return null
}

/** Mulberry32: the seed alone decides the sequence. */
export function seededRandom(seed: number) {
  let state = seed | 0
  return () => {
    state = (state + 0x6d2b79f5) | 0
    let value = Math.imul(state ^ (state >>> 15), state | 1)
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61)
    return ((value ^ (value >>> 14)) >>> 0) / 2 ** 32
  }
}

export function shuffle<T>(items: readonly T[], random: () => number) {
  const shuffled = [...items]
  for (let index = shuffled.length - 1; index > 0; index--) {
    const other = Math.floor(random() * (index + 1))
    ;[shuffled[index], shuffled[other]] = [shuffled[other]!, shuffled[index]!]
  }
  return shuffled
}
