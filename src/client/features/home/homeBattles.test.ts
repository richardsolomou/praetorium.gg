import { expect, it } from 'vitest'
import type { Battle } from '../battles/battle'
import { homeBattles } from './homeBattles'

const HOUR = 60 * 60 * 1_000
const NOW = 100 * 24 * HOUR
const battle = (token: string, status: Battle['status'], hoursAgo: number) =>
  ({ token, status, lastActivity: NOW - hoursAgo * HOUR }) as unknown as Battle
const tokens = (battles: readonly Battle[], now = NOW) => {
  const { live, going, finished } = homeBattles(battles, now)
  return { live: live?.token, going: going.map(({ token }) => token), finished: finished.map(({ token }) => token) }
}

it('leads with a game being played until nobody has touched it for two hours', () => {
  const battles = [battle('game', 'playing', 1), battle('setup', 'setup', 0), battle('won', 'finished', 3)]

  expect(tokens(battles)).toEqual({ live: 'game', going: ['setup'], finished: ['won'] })
  expect(tokens(battles, NOW + 2 * HOUR)).toEqual({ live: undefined, going: ['game', 'setup'], finished: ['won'] })
})

it('leaves out a game given up on weeks ago', () => {
  expect(tokens([battle('old', 'playing', 15 * 24)])).toEqual({ live: undefined, going: [], finished: [] })
})
