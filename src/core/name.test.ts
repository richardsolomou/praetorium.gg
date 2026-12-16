import { describe, expect, it } from 'vitest'
import { normalizedName, normalizedNameVariants, unitNameKey } from './name'

describe('normalized name', () => {
  it('folds case, non-breaking spaces and repeated whitespace', () => {
    expect(normalizedName('  Storm\u00a0  Guardians ')).toBe('storm guardians')
  })

  it.each([
    ['Storm Guardians', ['storm guardians', 'storm guardian']],
    ['Weapon Battery', ['weapon battery', 'weapon batteries']],
    ['Weapon Batteries', ['weapon batteries', 'weapon battery']],
    ['Navis Armsmen', ['navis armsmen', 'navis armsman']],
    ['Hunting Wolves', ['hunting wolves', 'hunting wolf']],
    ['Hunting Wolf', ['hunting wolf', 'hunting wolves']],
  ])('offers the trailing plural variant of %s', (name, variants) => {
    expect(normalizedNameVariants(name)).toEqual(variants)
  })

  it("finds a unit by either apostrophe, as VS Data prints Von Ryan’s Leapers and the catalogue Von Ryan's", () => {
    expect(unitNameKey('Von Ryan’s  Leapers')).toBe("von ryan's leapers")
  })
})
