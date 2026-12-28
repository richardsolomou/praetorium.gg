import { expect, it } from 'vitest'
import type { Battle } from './battle'
import { battleLine } from './battleLine'

it('says a battle with a friend is on now only while someone is still playing it', () => {
  const battle = {
    status: 'playing',
    sides: [0, 1],
    players: ['Me', 'Sam'],
    playerDetails: [
      { id: 'me', name: 'Me' },
      { id: 'sam', name: 'Sam' },
    ],
    armies: [],
    detachments: [],
    scores: [40, 35],
  } as unknown as Battle
  expect(battleLine(battle, 'me', 'sam')).toBe('Playing now, 40–35')
  expect(battleLine(battle, 'me', 'sam', false)).toBe('Not finished, 40–35')
})
