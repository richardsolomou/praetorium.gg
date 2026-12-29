import { describe, expect, it } from 'vitest'
import {
  eliminationComplete,
  eliminationPairings,
  eliminationTable,
  eliminationWinners,
  listRepeats,
  remainingSlots,
  type EliminationFixture,
} from './leagueElimination'

const people = (...ids: string[]) => ids.map((userId) => ({ userId, withdrawn: false }))
const game = (round: number, aId: string, bId: string, lists: [number, number], outcome: EliminationFixture['outcome']) => ({
  round,
  aId,
  bId,
  lists,
  outcome,
})

describe('a list elimination league’s table', () => {
  it('takes out the list that lost, names what beat it and leaves the winner’s in play', () => {
    const [alice, bob] = eliminationTable(people('alice', 'bob'), 2, [game(1, 'alice', 'bob', [2, 1], 'a')])
    expect(alice).toMatchObject({ userId: 'alice', remaining: 2, won: 1, lists: [null, null] })
    expect(bob).toMatchObject({ userId: 'bob', remaining: 1, lists: [{ round: 1, by: 'alice' }, null] })
    expect(remainingSlots(bob)).toEqual([2])
  })

  it('takes nothing out for a draw or a game still being played', () => {
    const table = eliminationTable(people('alice', 'bob'), 2, [
      game(1, 'alice', 'bob', [1, 1], 'draw'),
      game(2, 'alice', 'bob', [1, 1], null),
    ])
    expect(table.map((row) => row.remaining)).toEqual([2, 2])
  })

  it('puts players who are out below everyone with a list, the last out first', () => {
    const table = eliminationTable(people('alice', 'bob', 'carol'), 1, [
      game(1, 'alice', 'bob', [1, 1], 'a'),
      game(2, 'alice', 'carol', [1, 1], 'a'),
    ])
    expect(table.map((row) => row.userId)).toEqual(['alice', 'carol', 'bob'])
  })
})

describe('who wins', () => {
  const fixtures = [game(1, 'alice', 'bob', [1, 1], 'a')]

  it('is over only once the round is finished and one player has a list', () => {
    const table = eliminationTable(people('alice', 'bob'), 1, fixtures)
    expect(eliminationComplete(table, fixtures, false)).toBe(true)
    expect(eliminationComplete(table, fixtures, true)).toBe(false)
    expect(eliminationComplete(eliminationTable(people('alice', 'bob'), 2, fixtures), fixtures, false)).toBe(false)
    expect(eliminationWinners(table)).toEqual(['alice'])
  })

  it('shares a league ended early between those level on lists, and gives one without a game to nobody', () => {
    expect(eliminationWinners(eliminationTable(people('alice', 'bob', 'carol'), 2, fixtures)).toSorted()).toEqual(['alice', 'carol'])
    expect(eliminationWinners(eliminationTable(people('alice', 'bob'), 2, []))).toEqual([])
  })

  it('never goes to a player who withdrew', () => {
    const players = [{ userId: 'alice', withdrawn: true }, ...people('bob')]
    expect(eliminationWinners(eliminationTable(players, 2, fixtures))).toEqual(['bob'])
  })
})

describe('pairing a round', () => {
  const met = (pairs: [string, string | null][]) =>
    pairs
      .map((pair) =>
        pair
          .map((id) => id ?? 'bye')
          .toSorted()
          .join('-'),
      )
      .toSorted()

  it('leaves out players without a list and avoids a rematch while it can', () => {
    const fixtures = [game(1, 'a', 'b', [1, 1], 'draw'), game(1, 'c', 'd', [1, 1], 'draw'), game(1, 'e', 'f', [1, 1], 'a')]
    const table = eliminationTable(people('a', 'b', 'c', 'd', 'e', 'f'), 1, fixtures)
    const pairs = eliminationPairings(table, fixtures, () => 0)
    expect(pairs.flat()).not.toContain('f')
    expect(met(pairs)).not.toContain('a-b')
    expect(met(pairs)).not.toContain('c-d')
  })

  it('gives the bye to a player who has had the fewest', () => {
    const bye = (round: number, aId: string) => ({ round, aId, bId: null, lists: null, outcome: null })
    const fixtures = [game(1, 'a', 'b', [1, 1], 'draw'), bye(1, 'c'), game(2, 'a', 'c', [1, 1], 'draw'), bye(2, 'b')]
    expect(eliminationPairings(eliminationTable(people('a', 'b', 'c'), 2, fixtures), fixtures, () => 0)).toContainEqual(['a', null])
  })

  it('spreads repeat meetings once everyone has met', () => {
    const everyone = ['a', 'b', 'c', 'd']
    const fixtures = [
      ...everyone.flatMap((one, at) => everyone.slice(at + 1).map((other) => game(1, one, other, [1, 1], 'draw'))),
      game(2, 'a', 'b', [1, 1], 'draw'),
      game(2, 'c', 'd', [1, 1], 'draw'),
    ]
    const pairs = met(eliminationPairings(eliminationTable(people(...everyone), 2, fixtures), fixtures, () => 0))
    expect(pairs).not.toContain('a-b')
  })
})

describe('how a player’s lists must differ', () => {
  const list = (catalogueId: string, ...detachmentIds: string[]) => ({ catalogueId, detachmentIds })

  it('refuses a shared detachment, a shared faction or nothing, as the league asks', () => {
    const others = [list('necrons', 'awakened', 'court')]
    expect(listRepeats('detachments', list('necrons', 'court'), others)).toBe('detachment')
    expect(listRepeats('detachments', list('necrons', 'hypercrypt'), others)).toBeNull()
    expect(listRepeats('factions', list('necrons', 'hypercrypt'), others)).toBe('faction')
    expect(listRepeats('factions', list('orks', 'waaagh'), others)).toBeNull()
    expect(listRepeats('any', list('necrons', 'court'), others)).toBeNull()
  })
})
