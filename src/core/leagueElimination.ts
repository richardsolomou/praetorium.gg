import { shuffle } from './seededRandom'

/**
 * A league where each player brings several lists and a list that loses is out. A player with none left is out too, and the last
 * one with a list wins. Who has lost what always folds from the finished fixtures.
 */

export const LEAGUE_LISTS_MIN = 2
export const LEAGUE_LISTS_MAX = 5
export const LEAGUE_LISTS_DEFAULT = 3

/** How different one player's lists must be from each other. */
export const LIST_VARIETIES = ['detachments', 'factions', 'any'] as const
export type ListVariety = (typeof LIST_VARIETIES)[number]

/** `lists` holds the slots `aId` and `bId` brought, null until both have chosen. */
export type EliminationFixture = {
  round: number
  aId: string
  bId: string | null
  lists: readonly [number, number] | null
  outcome: 'a' | 'b' | 'draw' | null
}

type Elimination = { round: number; by: string }
export type EliminationRow = {
  userId: string
  withdrawn: boolean
  played: number
  won: number
  remaining: number
  /** One entry per slot, from slot 1: what took that list out, or null while it can still be played. */
  lists: (Elimination | null)[]
}

const stillIn = (row: Pick<EliminationRow, 'withdrawn' | 'remaining'>) => !row.withdrawn && row.remaining > 0

/** Most lists left first, then most games won; players who are out follow, the last to go first. */
export function eliminationTable(
  players: readonly { userId: string; withdrawn: boolean }[],
  listsEach: number,
  fixtures: readonly EliminationFixture[],
): EliminationRow[] {
  const rows = new Map(
    players.map(({ userId, withdrawn }): [string, EliminationRow] => [
      userId,
      { userId, withdrawn, played: 0, won: 0, remaining: listsEach, lists: Array.from({ length: listsEach }, () => null) },
    ]),
  )
  for (const { round, aId, bId, lists, outcome } of fixtures) {
    if (outcome === null || bId === null || !lists) continue
    for (const [userId, opponentId, slot, won] of [
      [aId, bId, lists[0], outcome === 'a'],
      [bId, aId, lists[1], outcome === 'b'],
    ] as const) {
      const row = rows.get(userId)
      if (!row) continue
      row.played += 1
      if (won) row.won += 1
      else if (outcome !== 'draw' && row.lists[slot - 1] === null) {
        row.lists[slot - 1] = { round, by: opponentId }
        row.remaining -= 1
      }
    }
  }
  const lastRound = (row: EliminationRow) => Math.max(0, ...row.lists.map((list) => list?.round ?? 0))
  return [...rows.values()].toSorted(
    (one, other) =>
      Number(stillIn(other)) - Number(stillIn(one)) ||
      Number(one.withdrawn) - Number(other.withdrawn) ||
      other.remaining - one.remaining ||
      (stillIn(one) ? 0 : lastRound(other) - lastRound(one)) ||
      other.won - one.won ||
      (one.userId < other.userId ? -1 : 1),
  )
}

export const eliminationPlayers = (table: readonly EliminationRow[]) => table.filter(stillIn).map((row) => row.userId)

/**
 * The lists an unplayed fixture's players may bring. A corrected earlier result can put a chosen list out, which then no longer
 * counts as chosen, or leave a player none, which voids the fixture as withdrawing does.
 */
export function standingPicks(
  table: readonly EliminationRow[],
  fixture: { aId: string; bId: string | null },
  picks: readonly (number | null)[],
) {
  const rowOf = (userId: string | null) => table.find((row) => row.userId === userId)
  return [fixture.aId, fixture.bId].map((userId, at) => {
    const pick = picks[at] ?? null
    return pick !== null && remainingSlots(rowOf(userId)).includes(pick) ? pick : null
  })
}

/** Whether a round still waits on this fixture: both players are in the league, and once unplayed, both have a list to bring. */
export function eliminationFixtureWaits(
  table: readonly EliminationRow[],
  fixture: { aId: string; bId: string | null; started: boolean; finished: boolean },
) {
  if (fixture.bId === null || fixture.finished) return false
  return [fixture.aId, fixture.bId].every((userId) => {
    const row = table.find((candidate) => candidate.userId === userId)
    return row !== undefined && !row.withdrawn && (fixture.started || row.remaining > 0)
  })
}

/** Over once a round has been paired, none of its games is left to finish and one player at most still has a list. */
export const eliminationComplete = (table: readonly EliminationRow[], fixtures: readonly unknown[], unfinished: boolean) =>
  fixtures.length > 0 && !unfinished && eliminationPlayers(table).length <= 1

/** A league ended early goes to whoever has the most lists left, shared when level; nobody wins one without a finished game. */
export function eliminationWinners(table: readonly EliminationRow[]) {
  const standing = table.filter(stillIn)
  if (!table.some((row) => row.played)) return []
  return standing.filter((row) => row.remaining === standing[0]!.remaining).map((row) => row.userId)
}

/** The slots a player may still bring. */
export const remainingSlots = (row: Pick<EliminationRow, 'lists'> | undefined) =>
  row?.lists.flatMap((lost, index) => (lost ? [] : [index + 1])) ?? []

/**
 * Pairs everybody still in: at random for the first round, then level with level, meeting the fewest familiar opponents. An odd
 * number sits out the lowest-placed of those with the fewest byes so far.
 */
export function eliminationPairings(
  table: readonly EliminationRow[],
  fixtures: readonly Pick<EliminationFixture, 'aId' | 'bId'>[],
  random: () => number,
): [string, string | null][] {
  const standing = eliminationPlayers(table)
  const order = fixtures.length ? standing : shuffle(standing.toSorted(), random)
  const byes = (userId: string) => fixtures.filter((fixture) => fixture.bId === null && fixture.aId === userId).length
  let bye: string | null = null
  if (order.length % 2) {
    const fewest = Math.min(...order.map(byes))
    bye = order.findLast((userId) => byes(userId) === fewest)!
    order.splice(order.indexOf(bye), 1)
  }
  const met = (one: string, other: string) =>
    fixtures.filter(({ aId, bId }) => (aId === one && bId === other) || (aId === other && bId === one)).length
  const pairs = pairUp(order, met)
  return [...pairs, ...(bye ? [[bye, null] as [string, null]] : [])]
}

/** Takes each player's least familiar opponent in table order, then swaps partners while that brings fewer repeat meetings. */
function pairUp(order: readonly string[], met: (one: string, other: string) => number) {
  const left = [...order]
  const pairs: [string, string][] = []
  while (left.length > 1) {
    const one = left.shift()!
    const fewest = Math.min(...left.map((other) => met(one, other)))
    pairs.push([
      one,
      ...left.splice(
        left.findIndex((other) => met(one, other) === fewest),
        1,
      ),
    ] as [string, string])
  }
  const cost = (...some: [string, string][]) => some.reduce((sum, [one, other]) => sum + met(one, other) ** 2, 0)
  for (let improved = true; improved;) {
    improved = false
    for (let at = 0; at < pairs.length; at++)
      for (let next = at + 1; next < pairs.length; next++) {
        const [[a, b], [c, d]] = [pairs[at]!, pairs[next]!]
        for (const [first, second] of [
          [
            [a, c],
            [b, d],
          ],
          [
            [a, d],
            [b, c],
          ],
        ] as [string, string][][])
          if (cost(first!, second!) < cost(pairs[at]!, pairs[next]!)) {
            pairs[at] = first!
            pairs[next] = second!
            improved = true
          }
      }
  }
  return pairs
}

type ListIdentity = { catalogueId: string; detachmentIds?: readonly string[] }

/** What a list repeats from another its player has sealed for the league, or null when it differs as the league asks. */
export function listRepeats(
  variety: ListVariety,
  list: ListIdentity | null | undefined,
  others: readonly (ListIdentity | null | undefined)[],
) {
  if (variety === 'any' || !list) return null
  const repeated = others.some(
    (other) =>
      other?.catalogueId === list.catalogueId &&
      (variety === 'factions' || list.detachmentIds?.some((id) => other.detachmentIds?.includes(id))),
  )
  return repeated ? (variety === 'factions' ? ('faction' as const) : ('detachment' as const)) : null
}
