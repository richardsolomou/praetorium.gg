import { describe, expect, it } from 'vitest'
import { keepWithdrawn } from './keepWithdrawn'

// The Incubi's shrine token key, withdrawn because two takes are refused by VS Data's checker, which a run that reads a
// size where BSData takes one would map again.
const key = 'a272-dbaa-3d38-b00a|a272-dbaa-3d38-b00a'
const mapped = {
  choices: { [key]: { options: { 'drukhari.incubi.incubi-wargear': { 'drukhari.incubi.incubi-shrine-token': 1 } } } },
  unmatched: [],
}

describe('a withdrawn options key', () => {
  it('stays unmatched though a fresh run maps it again', () => {
    expect(keepWithdrawn(mapped, { choices: {}, unmatched: [key] }, [key])).toEqual({ choices: {}, unmatched: [key] })
  })

  it('keeps its value while the frozen map still holds it mapped', () => {
    expect(keepWithdrawn(mapped, mapped, [key])).toBe(mapped)
  })
})
