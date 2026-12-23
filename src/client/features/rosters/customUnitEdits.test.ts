import { describe, expect, it } from 'vitest'
import { type CustomUnit, unitStatsSchema, weaponStatsSchema } from '../../../core/customUnits'
import { diceSteps, invulnerableSteps, numberSteps, staleLines, withoutLines, withUnitStat, withWeaponStat } from './customUnitEdits'

describe('a custom unit’s steppers', () => {
  it('set a stat on every line that reads alike and put it back without leaving an empty line', () => {
    const changed = withUnitStat({ points: 10 }, ['a', 'b'], 'wounds', 4)
    expect(changed).toEqual({ points: 10, units: { a: { wounds: 4 }, b: { wounds: 4 } } })
    expect(withUnitStat(changed, ['a', 'b'], 'wounds', undefined)).toEqual({ points: 10 })
    expect(withWeaponStat(withWeaponStat({}, 'w', 'ap', -2), 'w', 'ap', undefined)).toEqual({})
  })

  it('offer only values the stored schema takes, the printed one as no change', () => {
    const saves = numberSteps('save', '3+', undefined)
    expect(saves.map(([value]) => value)).toEqual([7, 6, 5, 4, undefined, 2])
    for (const [value] of saves) if (value !== undefined) expect(unitStatsSchema.safeParse({ save: value }).success).toBe(true)
    expect(numberSteps('wounds', '5', 40).at(-1)).toEqual([40, '40'])
    for (const [value] of [...diceSteps('D6', undefined), ...diceSteps('2', undefined)])
      if (value !== undefined) expect(weaponStatsSchema.safeParse({ attacks: value }).success).toBe(true)
    expect(diceSteps('D6+1', undefined).slice(0, 3)).toEqual([
      ['D6', 'D6'],
      [undefined, 'D6+1'],
      ['D6+2', 'D6+2'],
    ])
    expect(invulnerableSteps('4+').map(([value]) => value)).toEqual([null, 6, 5, undefined, 3, 2])
    expect(invulnerableSteps(undefined)[0]).toEqual([undefined, 'None'])
  })

  it('name the changed lines the datasheet no longer has, and take away only those', () => {
    const custom: CustomUnit = {
      points: 5,
      units: { kept: { wounds: 4 }, gone: { toughness: 6 } },
      weapons: { bolter: { ap: -1 }, retired: { strength: 9 } },
    }
    const stale = staleLines(custom, { profiles: [{ id: 'vs:kept|bearer' }, { id: 'bolter' }] })
    expect(stale).toEqual(['gone', 'retired'])
    expect(withoutLines(custom, stale)).toEqual({ points: 5, units: { kept: { wounds: 4 } }, weapons: { bolter: { ap: -1 } } })
    // A sheet naming no VS Data line can't tell which lines are gone.
    expect(staleLines(custom, { profiles: [{ id: 'bolter' }] })).toEqual([])
  })
})
