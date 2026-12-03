import { describe, expect, it } from 'vitest'
import { fieldedWoundsOf, modelLinesOf, toughnessOf } from './catalogue'
import { datasheetFixture } from '../core/datasheet.fixtures'
import { MODEL_LINES_MAX } from '../core/commands'
import { factsKey } from '../core/textFacts'
import { textToken } from '../core/sourceText'

const unitProfile = (name: string, wounds: string) => ({ id: name, name, type: 'Unit', values: [{ name: 'W', value: wounds }] })
const rifle = { id: 'rifle', name: 'Rifle', type: 'Ranged Weapons', values: [{ name: 'A', value: '2' }] }
const carrier = (name: string, models: number) => ({ name, models, weapons: [] })
const squad = [carrier('Sergeant', 1), carrier('Trooper', 4)]

describe('the toughness of a unit', () => {
  it('is the highest its unit profiles state', () => {
    const profile = (toughness: string) => ({
      type: 'Unit',
      values: [
        { name: 'M', value: '6"' },
        { name: 'T', value: toughness },
        { name: 'W', value: '2' },
      ],
    })
    expect(toughnessOf([profile('4'), profile('5')])).toBe(5)
  })

  it('is read whatever the book calls the characteristic or pads it with', () => {
    expect(toughnessOf([{ type: 'Unit', values: [{ name: ' Toughness ', value: '6' }] }])).toBe(6)
  })

  it('ignores a weapon profile and a profile that states no number', () => {
    const profiles = [
      { type: 'Ranged Weapons', values: [{ name: 'T', value: '9' }] },
      { type: 'Unit', values: [{ name: 'T', value: '-' }] },
      { type: 'Unit', values: [{ name: 'T', value: '4' }] },
    ]
    expect(toughnessOf(profiles)).toBe(4)
  })
})

describe('the wounds every fielded model has', () => {
  it('is the one unit profile printed for all of them, though a weapon profile stands beside it', () => {
    const sheet = datasheetFixture({ profiles: [unitProfile('Squad', '2'), rifle] })
    expect(fieldedWoundsOf(squad, sheet)).toBe(2)
  })
})

describe('the model lines a battle names casualties by', () => {
  it('name no wounds where every model has the same', () => {
    const sheet = datasheetFixture({ profiles: [unitProfile('Sergeant', '2'), unitProfile('Trooper', '2'), rifle] })
    expect(modelLinesOf(squad, [], 5, sheet)).toEqual([
      { name: 'Sergeant', models: 1, wargear: [] },
      { name: 'Trooper', models: 4, wargear: [] },
    ])
  })

  it('name each line its wounds when asked to, from the one unit profile printed for them all', () => {
    const sheet = datasheetFixture({ profiles: [unitProfile('Squad', '2'), rifle] })
    expect(modelLinesOf(squad, [], 5, sheet, undefined, true)).toEqual([
      { name: 'Sergeant', models: 1, wargear: [], wounds: 2 },
      { name: 'Trooper', models: 4, wargear: [], wounds: 2 },
    ])
  })

  it('name no wounds for a unit with no datasheet', () => {
    expect(modelLinesOf(squad, [], 5, null)).toEqual([
      { name: 'Sergeant', models: 1, wargear: [] },
      { name: 'Trooper', models: 4, wargear: [] },
    ])
  })

  it('are nothing for a unit of one kind of model', () => {
    expect(modelLinesOf([carrier('Trooper', 5)], [], 5, null)).toBeUndefined()
  })

  it('are nothing where they do not add up to the unit', () => {
    expect(modelLinesOf(squad, [], 6, null)).toBeUndefined()
  })

  it('are nothing for a unit of more kinds than a battle tracks', () => {
    const kinds = (count: number) => Array.from({ length: count }, (_, at) => carrier(`Model ${at}`, 1))
    expect(modelLinesOf(kinds(MODEL_LINES_MAX), [], MODEL_LINES_MAX, null)).toHaveLength(MODEL_LINES_MAX)
    expect(modelLinesOf(kinds(MODEL_LINES_MAX + 1), [], MODEL_LINES_MAX + 1, null)).toBeUndefined()
  })

  // Such a piece splits its bearer off into a line of its own, unless the unit rather than a model has it.
  describe('of a unit that takes a piece of wargear no weapon names', () => {
    const troopers = [carrier('Trooper', 5)]
    const wargear = [{ name: 'Signal drone', count: 1 }]

    it('are nothing where the card says the unit has it', () => {
      const sheet = datasheetFixture({ wargearOptions: ['This unit can have 1 Signal drone.'] })
      expect(modelLinesOf(troopers, wargear, 5, sheet)).toBeUndefined()
    })

    it('are nothing where the facts recorded for the card say the unit has it', () => {
      const option = textToken({ file: '0123abcd', transform: 'prose', hash: '0123456789abcdef' })
      const facts = new Map([[factsKey(option), { unitHeldWargear: ['Signal drone'] }]])
      expect(modelLinesOf(troopers, wargear, 5, datasheetFixture({ wargearOptions: [option] }), facts)).toBeUndefined()
    })
  })
})
