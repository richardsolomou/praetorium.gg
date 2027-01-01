import { describe, expect, it } from 'vitest'
import { hasWarlordToggle, isLegacyUnitCompositionChoice } from './unitChoices'

describe('isLegacyUnitCompositionChoice', () => {
  it.each([
    [' Unit Composition ', [], true],
    ['Wolf Pack', ['1 model', ' 10  Models '], true],
    ['Squad', [], false],
    ['Wolf Pack', ['5 models', 'Sergeant'], false],
    ['Wolf Pack', ['x5 models'], false],
    ['Wolf Pack', ['5 models each'], false],
  ])('reads %j with options %j as picking the squad size: %s', (name, options, expected) => {
    expect(isLegacyUnitCompositionChoice({ name, options: options.map((optionName) => ({ name: optionName })) })).toBe(expected)
  })
})

describe('hasWarlordToggle', () => {
  it('counts only a taken Warlord as one', () => {
    expect(hasWarlordToggle([{ name: 'Retinue', selected: true }])).toBe(false)
  })
})
