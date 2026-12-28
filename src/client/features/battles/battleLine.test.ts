import { expect, it } from 'vitest'
import type { Battle } from './battle'
import { battleLine } from './battleLine'

it('leaves a friend their own line names out of their result, by who won rather than the score', () => {
  const battle = {
    status: 'finished',
    sides: [0, 1],
    players: ['Me', 'Sam'],
    playerIds: ['me', 'sam'],
    playerDetails: [
      { id: 'me', name: 'Me' },
      { id: 'sam', name: 'Sam' },
    ],
    armies: [],
    detachments: [],
    scores: [40, 35],
    result: { reason: 'conceded', concededBy: 'me' },
  } as unknown as Battle
  expect(battleLine(battle, 'me', 'sam')).toEqual({ text: null, score: '40–35', outcome: 'lost' })
  expect(battleLine(battle, 'me').text).toBe('You lost to Sam')
})
