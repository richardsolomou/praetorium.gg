import { describe, expect, it } from 'vitest'
import type { Datasheet } from '../core/datasheet'
import type { CoreAbility } from '../core/vsDataConstruction'
import { withVsCoreValues } from './vsDataCoreAbilities'

const core = (name: string, extra: Partial<Datasheet['abilities'][number]> = {}): Datasheet['abilities'][number] => ({
  id: name,
  name,
  description: '⟦rule⟧',
  kind: 'core',
  ...extra,
})
const names = (abilities: Datasheet['abilities']) => abilities.map((ability) => ability.name)

describe('withVsCoreValues', () => {
  it("takes each printed core ability's value from VS Data's typed core abilities", () => {
    const typed: CoreAbility[] = [
      { ability: 'feel-no-pain', threshold: 5 },
      { ability: 'scouts', inches: 8 },
      { ability: 'deadly-demise', mortalWounds: 'D6+2' },
    ]
    const valued = withVsCoreValues([core('Feel No Pain'), core('Scouts 6"'), core('Deadly Demise D6')], typed)
    expect(names(valued)).toEqual(['Feel No Pain 5+', 'Scouts 8"', 'Deadly Demise D6+2'])
    // The simulator reads a Feel No Pain roll by the typed ability its row holds, not by its name.
    expect(valued.map((ability) => ability.core)).toEqual(typed)
  })

  it('keeps a name that already prints the typed value, and still holds the typed ability', () => {
    const typed: CoreAbility[] = [{ ability: 'feel-no-pain', threshold: 5 }]
    const valued = withVsCoreValues([core('Feel No Pain 5+')], typed)
    expect(names(valued)).toEqual(['Feel No Pain 5+'])
    expect(valued[0]?.core).toEqual(typed[0])
  })

  it('adds a Feel No Pain VS Data gives the whole unit where the sheet prints none, with its typed roll', () => {
    const typed: CoreAbility[] = [{ ability: 'deep-strike' }, { ability: 'feel-no-pain', threshold: 5 }]
    const valued = withVsCoreValues([core('Deep Strike')], typed)
    expect(names(valued)).toEqual(['Deep Strike', 'Feel No Pain 5+'])
    expect(valued.at(-1)?.core).toEqual(typed[1])
  })

  it("adds no Feel No Pain the unit's selections take away", () => {
    expect(names(withVsCoreValues([], [{ ability: 'feel-no-pain', threshold: 5 }], (name) => name === 'Feel No Pain 5+'))).toEqual([])
  })

  it('keeps the name where VS Data could not read the core abilities, or reads them only for some models', () => {
    const printed = [core('Feel No Pain 6+'), core('Scouts 6"')]
    expect(withVsCoreValues(printed, undefined)).toBe(printed)
    expect(names(withVsCoreValues(printed, [{ ability: 'feel-no-pain', threshold: 4, models: ['sergeant'] }]))).toEqual([
      'Feel No Pain 6+',
      'Scouts 6"',
    ])
  })

  it('leaves a granted or model-limited Feel No Pain to the rule giving it', () => {
    const printed = [core('Feel No Pain 4+', { source: 'Apothecary' }), core('Feel No Pain 6+', { models: 'CHARACTER' })]
    expect(names(withVsCoreValues(printed, [{ ability: 'feel-no-pain', threshold: 5 }]))).toEqual([
      'Feel No Pain 4+',
      'Feel No Pain 6+',
      'Feel No Pain 5+',
    ])
  })
})
