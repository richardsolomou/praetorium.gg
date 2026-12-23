import { describe, expect, it } from 'vitest'
import { type CustomUnit, unitStatsSchema, weaponStatsSchema } from '../../../core/customUnits'
import {
  diceSteps,
  invulnerableSteps,
  markedCustomFigures,
  numberSteps,
  paneCustomStats,
  staleLines,
  typedSaves,
  withoutLines,
  withUnitStat,
  withWeaponStat,
} from './customUnitEdits'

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

  it('offer to take away saves a line holds only against some attacks, which the statline does not print', () => {
    const saves = [
      { profile: 'wyches', roll: 6, against: 'ranged' as const },
      { profile: 'wyches', roll: 4, against: 'melee' as const },
      { profile: 'wyches', roll: 5, conditional: true as const },
      { profile: 'hekatrix', roll: 3 },
    ]
    const held = typedSaves(saves, ['wyches'])
    expect(held).toEqual({ best: 4, label: '6+ ranged, 4+ melee, 5+ conditional' })
    expect(typedSaves(saves, ['kabalites'])).toBeUndefined()
    expect(invulnerableSteps(undefined, held).slice(0, 3)).toEqual([
      [null, 'None'],
      [undefined, '4+*'],
      [6, '6+'],
    ])
    expect(invulnerableSteps(undefined)[0]).toEqual([undefined, 'None'])
  })

  it('start from the save an Enhancement gives a unit that prints none, and offer only better ones, which it cannot undo', () => {
    expect(invulnerableSteps(undefined, undefined, 5)).toEqual([
      [undefined, '5+'],
      [4, '4+'],
      [3, '3+'],
      [2, '2+'],
    ])
  })
})

describe('a custom unit in the loadout pane', () => {
  it('takes its controls from customise mode, never from whether the unit is customised', () => {
    const onChange = () => undefined
    expect(paneCustomStats(undefined, onChange)).toEqual({ custom: {}, onChange })
    const stats: CustomUnit = { units: { captain: { toughness: 6 } } }
    expect(paneCustomStats(stats, undefined)).toEqual({ custom: stats })
    // Points and abilities change no figure the pane prints, so it reads as main's.
    expect(paneCustomStats({ points: 10, abilities: [{ name: 'Veteran', description: '' }] }, undefined)).toBeUndefined()
    expect(paneCustomStats(undefined, undefined)).toBeUndefined()
  })

  it('marks each figure a customisation changes as modified from the printed one, under what else modifies it', () => {
    const custom: CustomUnit = { units: { captain: { toughness: 6 } }, weapons: { bolter: { strength: 5, attacks: '3' } } }
    const printed = {
      profiles: [
        {
          id: 'vs:captain|bearer',
          name: 'Captain',
          type: 'Unit',
          values: [
            { name: 'T', value: '4' },
            { name: 'W', value: '5' },
          ],
        },
        {
          id: 'bolter',
          name: 'Bolter',
          type: 'Ranged Weapons',
          values: [
            { name: 'A', value: '2', baseValue: '1', modifiers: ['Relic'] },
            { name: 'S', value: '4' },
            { name: 'BS', value: '3+' },
          ],
        },
      ],
    }
    // As the pane reads the customised unit: its own values, an Enhancement adding to the custom Attacks.
    const sheet = {
      profiles: [
        {
          ...printed.profiles[0]!,
          values: [
            { name: 'T', value: '6' },
            { name: 'W', value: '5' },
          ],
        },
        {
          ...printed.profiles[1]!,
          values: [
            { name: 'A', value: '4', baseValue: '3', modifiers: ['Relic'] },
            { name: 'S', value: '5' },
            { name: 'BS', value: '3+' },
          ],
        },
      ],
    }
    expect(markedCustomFigures(sheet, printed, custom).profiles.map(({ values }) => values)).toEqual([
      [
        { name: 'T', value: '6', baseValue: '4', modifiers: ['Custom'] },
        { name: 'W', value: '5' },
      ],
      [
        { name: 'A', value: '4', baseValue: '1', modifiers: ['Custom', 'Relic'] },
        { name: 'S', value: '5', baseValue: '4', modifiers: ['Custom'] },
        { name: 'BS', value: '3+' },
      ],
    ])
  })

  it('marks an invulnerable save a customisation sets as modified from the printed save, or from none', () => {
    const custom: CustomUnit = { units: { captain: { invulnerable: 3 }, squad: { invulnerable: 5 } } }
    const line = (id: string, value: string) => ({ id, name: id, type: 'Unit', values: [{ name: 'InSv', value }] })
    const printed = { profiles: [line('vs:captain', '4+'), line('vs:squad', '-')] }
    const sheet = { profiles: [line('vs:captain', '3+'), line('vs:squad', '5+')] }
    expect(markedCustomFigures(sheet, printed, custom).profiles.map(({ values }) => values)).toEqual([
      [{ name: 'InSv', value: '3+', baseValue: '4+', modifiers: ['Custom'] }],
      [{ name: 'InSv', value: '5+', baseValue: '—', modifiers: ['Custom'] }],
    ])
  })

  it('marks the copy of a weapon an Enhancement improves from the change to its printed line', () => {
    const weapon = (strength: string) => ({
      id: 'bolter|upgraded:relic',
      name: 'Bolter',
      type: 'Ranged Weapons',
      values: [{ name: 'S', value: strength }],
    })
    const marked = markedCustomFigures({ profiles: [weapon('6')] }, { profiles: [weapon('4')] }, { weapons: { bolter: { strength: 6 } } })
    expect(marked.profiles[0]!.values).toEqual([{ name: 'S', value: '6', baseValue: '4', modifiers: ['Custom'] }])
  })
})
