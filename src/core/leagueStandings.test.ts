import { describe, expect, it } from 'vitest'
import { leagueStandings, type LeagueMatch } from './leagueStandings'

const match = (a: string, b: string, outcome: LeagueMatch['outcome'], vp: [number, number] = [0, 0]): LeagueMatch => ({ a, b, outcome, vp })

describe('league standings', () => {
  it('breaks a tie on match points by victory points', () => {
    const rows = leagueStandings(['a', 'b', 'c', 'd'], [match('a', 'b', 'a', [60, 40]), match('c', 'd', 'a', [80, 20])])
    expect(rows.slice(0, 2).map((row) => row.userId)).toEqual(['c', 'a'])
  })

  it('breaks a tie on victory points by the strength of the schedule', () => {
    // b, z and d all won once on 50 VP; z beat someone who then won, d beat someone who never did.
    const rows = leagueStandings(
      ['b', 'c', 'd', 'e', 'z'],
      [match('z', 'b', 'a', [50, 50]), match('d', 'c', 'a', [50, 50]), match('b', 'e', 'a')],
    )
    expect(rows.slice(0, 3).map((row) => row.userId)).toEqual(['b', 'z', 'd'])
  })
})
