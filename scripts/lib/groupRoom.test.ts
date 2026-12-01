import { describe, expect, it } from 'vitest'
import { groupRoom } from './groupRoom'

const option = (id: string, count: number) => ({ id, count })
// A Dominion Squad as built with one special-weapon Dominion: her weapon group has room for four such Dominions.
const squad = (dominions: number, weapons: number) => ({
  choices: [
    { key: 'squad', room: 5, options: [option('simulacrum', 0), option('dominion', dominions)] },
    { key: 'squad/dominion/weapon', room: 4, options: [option('storm-bolter', weapons), option('flamer', 0)] },
  ],
})

describe('groupRoom', () => {
  it('holds a group beneath a model the squad fields one of to what that model holds', () => {
    const unit = squad(1, 1)
    expect(groupRoom(unit, unit.choices[1]!)).toBe(1)
  })

  it('keeps the group its own room where the squad fields several of the model', () => {
    const unit = squad(2, 2)
    expect(groupRoom(unit, unit.choices[1]!)).toBe(4)
  })

  it('keeps the group its own room where it holds nothing yet', () => {
    const unit = squad(1, 0)
    expect(groupRoom(unit, unit.choices[1]!)).toBe(4)
  })
})
