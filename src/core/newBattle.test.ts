import { describe, expect, it } from 'vitest'
import { guestSeatId, isGuestSeat, isPracticeSeat } from './newBattle'

describe('guest seats', () => {
  it('names a guest seat after the battle it sits in', () => {
    expect(guestSeatId('battle', 1)).toBe('guest:battle:1')
  })

  it('recognises a guest seat', () => {
    expect(isGuestSeat(guestSeatId('battle', 0))).toBe(true)
  })

  it('does not take an account for a guest', () => {
    expect(isGuestSeat('practice-opponent-1')).toBe(false)
  })

  it.each([
    ['a seat nobody signs in to', { id: 'practice-opponent-1', automated: true }, true],
    ['a guest', { id: guestSeatId('battle', 0), automated: true }, false],
    ['a signed-in player', { id: 'bob', automated: false }, false],
  ])('says whether %s is practice', (_, seat, practice) => {
    expect(isPracticeSeat(seat)).toBe(practice)
  })
})
