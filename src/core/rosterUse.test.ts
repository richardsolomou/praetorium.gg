import { describe, expect, it } from 'vitest'
import { isRosterNotUsable, ROSTER_NOT_USABLE } from './rosterUse'

describe('isRosterNotUsable', () => {
  it('recognises the refusal once it has crossed the wire', () => {
    expect(isRosterNotUsable(new Error(`${ROSTER_NOT_USABLE}: Pick a disposition.`))).toBe(true)
  })

  it.each([
    ['another refusal', new Error('you do not own this roster')],
    ['an error with no message', new Error('')],
    ['a rejection that is only text', `${ROSTER_NOT_USABLE}: Pick a disposition.`],
    ['null', null],
    ['undefined', undefined],
  ])('leaves %s alone', (_title, rejection) => {
    expect(isRosterNotUsable(rejection)).toBe(false)
  })
})
