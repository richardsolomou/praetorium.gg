import { describe, expect, it } from 'vitest'
import { stillConfirmed } from './optionLoadouts'

describe('a confirmed options.json key', () => {
  it('stays confirmed while the builder fills its guessed group as it did', () => {
    expect(stillConfirmed({ group: 'flamer' }, { status: 'match' }, { group: 'flamer' })).toBe(true)
  })

  it('is unsure again once the builder fills its guessed group with another option first', () => {
    expect(stillConfirmed({ group: 'flamer' }, { status: 'match' }, { group: 'meltagun' })).toBe(false)
  })

  it('stays confirmed with no guessed group while the builder still guesses none', () => {
    expect(stillConfirmed({}, { status: 'match' }, {})).toBe(true)
  })

  it('is unsure again once the builder guesses a group it was confirmed without', () => {
    expect(stillConfirmed({}, { status: 'match' }, { group: 'flamer' })).toBe(false)
  })
})
