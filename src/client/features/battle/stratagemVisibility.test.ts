import { describe, expect, it } from 'vitest'
import { hiddenNow, stratagemVisibleNow } from './stratagemVisibility'

describe('tracker stratagem visibility', () => {
  it.each([
    { does: 'hides an opponent-turn stratagem during your turn', turn: 'opponent-turn', phase: 'command', ownTurn: true, shown: false },
    {
      does: 'shows an opponent-turn stratagem during the opponent turn',
      turn: 'opponent-turn',
      phase: 'command',
      ownTurn: false,
      shown: true,
    },
    { does: 'hides a stratagem of another phase', turn: 'either', phase: 'fight', ownTurn: true, shown: false },
  ] as const)('$does', ({ turn, phase, ownTurn, shown }) => {
    expect(stratagemVisibleNow({ turn, phases: [phase] }, 'command', ownTurn)).toBe(shown)
  })

  it('reveals your-turn stratagems during the opponent turn when showing all', () => {
    expect(stratagemVisibleNow({ turn: 'your-turn', phases: ['command'] }, 'command', false, true)).toBe(true)
  })

  it('counts stratagems hidden by turn as well as by phase', () => {
    const pool = [
      { turn: 'your-turn' as const, phases: ['shooting' as const] },
      { turn: 'either' as const, phases: ['fight' as const] },
      { turn: 'opponent-turn' as const, phases: ['shooting' as const] },
    ]
    expect(hiddenNow(pool, 'shooting', false)).toBe(2)
  })

  it('shows a stratagem only in the turn its window names for this phase', () => {
    const windows = [
      { phase: 'shooting' as const, turn: 'opponent-turn' as const },
      { phase: 'fight' as const, turn: 'either' as const },
    ]
    const shown = (phase: 'shooting' | 'fight', ownTurn: boolean) => stratagemVisibleNow({ turn: 'either', windows }, phase, ownTurn)
    expect([shown('shooting', true), shown('shooting', false), shown('fight', true)]).toEqual([false, true, true])
  })
})
