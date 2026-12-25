import { describe, expect, it } from 'vitest'
import { dueSummary, settledMark } from './roundMarks'

const playing = (round: number, settlementRound: number | null = null) => ({ status: 'playing', round, settlementRound }) as const

describe('settled round', () => {
  it.each([
    { after: 'its last turn is scored', view: playing(3), round: 2 },
    { after: 'the round before, while its second turn waits to be scored', view: playing(3, 2), round: 1 },
  ])('counts the round once $after', ({ view, round }) => {
    expect(settledMark(view)).toEqual({ round, finished: false })
  })
})

describe('due summary', () => {
  const mark = (round: number, finished = false) => ({ round, finished })

  it.each([
    { when: 'nothing the first time a device sees a battle', shown: null, now: mark(2), due: null },
    { when: 'a round the device has not shown', shown: mark(1), now: mark(2), due: mark(2) },
    { when: 'no round again after an undo replays it', shown: mark(2), now: mark(2), due: null },
    { when: 'the end of a battle after its last round', shown: mark(4), now: mark(5, true), due: mark(5, true) },
    { when: 'the rounds of a battle reopened after ending early', shown: mark(2, true), now: mark(3), due: mark(3) },
  ])('shows $when', ({ shown, now, due }) => {
    expect(dueSummary(shown, now)).toEqual(due)
  })
})
