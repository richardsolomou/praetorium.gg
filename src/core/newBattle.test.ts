import { describe, expect, it } from 'vitest'
import { guestSeatId, isPracticeSeat } from './newBattle'

describe('guest seats', () => {
  it('names a guest seat after the battle it sits in', () => {
    expect(guestSeatId('battle', 1)).toBe('guest:battle:1')
  })

  it.each([
    ['a seat nobody signs in to', { id: 'practice-opponent-1', automated: true }, true],
    ['a guest', { id: guestSeatId('battle', 0), automated: true }, false],
    ['a signed-in player', { id: 'bob', automated: false }, false],
  ])('says whether %s is practice', (_, seat, practice) => {
    expect(isPracticeSeat(seat)).toBe(practice)
  })
})
