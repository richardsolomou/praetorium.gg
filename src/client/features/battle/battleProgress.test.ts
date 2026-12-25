import { describe, expect, it } from 'vitest'
import { completedSideRound } from './battleProgress'

describe('side turn progress', () => {
  const playing = (round: number, activePlayerId: string) =>
    ({
      status: 'playing',
      round,
      result: null,
      firstPlayerId: 'alice',
      activePlayerId,
    }) as const

  const finished = (round: number, reason: 'completed' | 'finished-early') =>
    ({ status: 'finished', round, result: { reason, concededBy: null }, firstPlayerId: 'alice', activePlayerId: null }) as const

  it.each([
    { when: 'the second side plays the final round', view: playing(5, 'bob'), first: 5, second: 4 },
    { when: 'the first side plays the final round', view: playing(5, 'alice'), first: 4, second: 4 },
    { when: 'the battle is finished', view: finished(5, 'completed'), first: 5, second: 5 },
    { when: 'the battle finished early', view: finished(4, 'finished-early'), first: 3, second: 3 },
  ])('counts the rounds each side has completed once $when', ({ view, first, second }) => {
    expect([completedSideRound(view, ['alice']), completedSideRound(view, ['bob'])]).toEqual([first, second])
  })
})
