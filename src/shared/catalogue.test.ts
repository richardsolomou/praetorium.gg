import { describe, expect, it } from 'vitest'
import {
  fieldedWoundsOf,
  type GrantedCharacteristics,
  keywordsIn,
  modelLinesOf,
  toughnessOf,
  withGrantedCharacteristics,
} from './catalogue'
import { datasheetFixture } from '../core/datasheet.fixtures'
import { bookOf, shelfOf } from '../server/catalogue.fixtures'
import { MODEL_LINES_MAX } from '../core/commands'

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

  it('name no wounds for a unit with no datasheet', () => {
    expect(modelLinesOf(squad, [], 5, null)).toEqual([
      { name: 'Sergeant', models: 1, wargear: [] },
      { name: 'Trooper', models: 4, wargear: [] },
    ])
  })

  it('are nothing for a unit whose models are all alike', () => {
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
  })
})

describe('the keywords of a unit', () => {
  const model = (id: string, name: string, extra = {}) => ({ id, name, type: 'model' as const, ...extra })
  const required = (id: string) => ({
    constraints: [{ id: `${id}-min`, type: 'min' as const, value: 1, field: 'selections', scope: 'parent' }],
  })
  const fromThisBook = { value: 1, field: 'selections', scope: 'primary-catalogue', childId: 'cat' }

  it('are none for an entry no book holds', () => {
    expect(keywordsIn(bookOf({}), 'cat', 'missing')).toEqual([])
  })

  // `keywordsOf` prints a linked keyword in the link's own wording before the category's name.
  it('are read in the book’s wording through the link a datasheet is, from the entry it links to, for each unit apart', () => {
    const link = (owner: string, category: string, name: string) => ({ id: `${owner}-${category}`, targetId: category, name })
    const book = bookOf({
      categoryEntries: [
        { id: 'vehicle', name: 'Vehicles' },
        { id: 'walking', name: 'Walker' },
        { id: 'infantry', name: 'Infantry' },
      ],
      sharedSelectionEntries: [
        {
          id: 'walker',
          name: 'Walker',
          type: 'model',
          categoryLinks: [link('walker', 'vehicle', 'Vehicle'), link('walker', 'walking', 'Walker')],
        },
      ],
      entryLinks: [{ id: 'walker-link', name: 'Walker', type: 'selectionEntry', targetId: 'walker' }],
      selectionEntries: [{ id: 'squad', name: 'Squad', type: 'unit', categoryLinks: [link('squad', 'infantry', 'Infantry')] }],
    })
    expect(keywordsIn(book, 'cat', 'walker-link')).toEqual(['Vehicle', 'Walker'])
    expect(keywordsIn(book, 'cat', 'squad')).toEqual(['Infantry'])
  })

  it('are those of the models a roster takes, not of the unit at its smallest', () => {
    const book = bookOf({
      categoryEntries: ['Infantry', 'Heavy'].map((name) => ({ id: name.toLowerCase(), name })),
      selectionEntries: [
        {
          id: 'squad',
          name: 'Squad',
          type: 'unit',
          categoryLinks: [{ id: 'squad-infantry', targetId: 'infantry', name: 'Infantry' }],
          selectionEntries: [
            model('trooper', 'Trooper', required('trooper')),
            model('gunner', 'Gunner', { categoryLinks: [{ id: 'gunner-heavy', targetId: 'heavy', name: 'Heavy' }] }),
          ],
        },
      ],
    })
    const selection = {
      id: 'squad',
      count: 1,
      selections: [
        { id: 'trooper', count: 1 },
        { id: 'gunner', count: 1 },
      ],
    }
    expect(keywordsIn(book, 'cat', 'squad')).toEqual(['Infantry'])
    expect(keywordsIn(book, 'cat', 'squad', { selection })).toEqual(['Heavy', 'Infantry'])
  })

  it('count what the book gives only to lists built from it', () => {
    const shelf = shelfOf(
      {
        categoryEntries: ['Infantry', 'Psyker', 'Deathwing'].map((name) => ({ id: name.toLowerCase(), name })),
        selectionEntries: [
          {
            id: 'squad',
            name: 'Squad',
            type: 'unit',
            categoryLinks: [{ id: 'squad-infantry', targetId: 'infantry', name: 'Infantry' }],
            modifiers: [{ type: 'add', field: 'category', value: 'deathwing', conditions: [{ type: 'instanceOf', ...fromThisBook }] }],
            selectionEntries: [
              model('seer', 'Seer', {
                ...required('seer'),
                categoryLinks: [{ id: 'seer-psyker', targetId: 'psyker', name: 'Psyker' }],
                modifiers: [{ type: 'set', field: 'hidden', value: true, conditions: [{ type: 'notInstanceOf', ...fromThisBook }] }],
              }),
            ],
          },
        ],
      },
      { name: 'Other book', catalogueLinks: [{ targetId: 'cat', importRootEntries: true }] },
    )
    expect(keywordsIn(shelf, 'cat', 'squad')).toEqual(['Deathwing', 'Infantry', 'Psyker'])
    expect(keywordsIn(shelf, 'cat-1', 'squad')).toEqual(['Infantry'])
  })

  it('print nothing for a keyword the list grants that the book never defines', () => {
    const book = bookOf({
      categoryEntries: [{ id: 'character', name: 'Character' }],
      selectionEntries: [
        {
          id: 'chaplain',
          name: 'Chaplain',
          type: 'model',
          categoryLinks: [{ id: 'link', targetId: 'character', name: 'Character' }],
          modifiers: [{ type: 'add', field: 'category', value: 'undefined-category' }],
        },
      ],
    })
    expect(keywordsIn(book, 'cat', 'chaplain')).toEqual(['Character'])
  })
})

describe('the characteristics wargear changes on a model', () => {
  const wounds = (value: string, more = {}) => [{ name: 'W', value, ...more }]
  const grant = (more: Partial<GrantedCharacteristics>): GrantedCharacteristics => ({
    source: 'Storm shield',
    changes: [{ kind: 'wounds', add: 1 }],
    bearers: [],
    someBearers: [],
    ability: 'Storm Shield',
    piece: 'Storm shield',
    displacedBy: [],
    ...more,
  })

  // VS Data's bearers are its Terminator and Terminator Sergeant; the catalogue names the sergeant's line for the piece instead.
  describe('on a line VS Data names otherwise', () => {
    const shield = grant({
      source: 'Bulwark',
      changes: [{ kind: 'wounds', add: 1, bearerOnly: true }],
      bearers: ['Terminator Sergeant', 'Terminator'],
      bearerIds: ['vs-sergeant', 'vs-terminator'],
    })

    it('is the bearer’s where the line stands for a bearer and names the piece', () => {
      const line = { models: ['vs-sergeant'], values: {} }
      expect(withGrantedCharacteristics(wounds('3'), [shield], 'Sergeant w/ Storm Shield', '', line)).toEqual(
        wounds('4', { baseValue: '3', modifiers: ['Bulwark'] }),
      )
      expect(withGrantedCharacteristics(wounds('3'), [shield], 'Sergeant w/ Lightning Claws', '', line)).toEqual(wounds('3'))
      expect(withGrantedCharacteristics(wounds('3'), [shield], 'Sergeant w/ Storm Shield', '', { ...line, models: ['vs-other'] })).toEqual(
        wounds('3'),
      )
    })

    it('stays as printed only where the line already prints its bearers’ value apart from VS Data’s', () => {
      const line = (value: string) => ({ models: ['vs-sergeant'], values: { wounds: value } })
      expect(withGrantedCharacteristics(wounds('4'), [shield], 'Sergeant w/ Storm Shield', '', line('3'))).toEqual(wounds('4'))
      expect(withGrantedCharacteristics(wounds('3'), [shield], 'Sergeant w/ Storm Shield', '', line('3'))).toEqual(
        wounds('4', { baseValue: '3', modifiers: ['Bulwark'] }),
      )
    })
  })

  it('stays as printed where the catalogue already credits the piece, in whatever case it writes it', () => {
    const values = wounds('4', { baseValue: '3', modifiers: ['Banner', 'STORM SHIELD'] })
    expect(withGrantedCharacteristics(values, [grant({})], 'Terminator', '')).toEqual(values)
  })

  it('sets a value before adding to it, whatever order the wargear comes in', () => {
    const piece = (name: string, changes: GrantedCharacteristics['changes']) => grant({ source: name, ability: name, piece: name, changes })
    const wargear = [
      piece('Banner', [{ kind: 'wounds', add: 1 }]),
      piece('Icon', [{ kind: 'wounds', add: 1 }]),
      piece('Relic', [{ kind: 'wounds', set: 5 }]),
    ]
    expect(withGrantedCharacteristics(wounds('3'), wargear, 'Terminator', '')).toEqual(
      wounds('7', { baseValue: '3', modifiers: ['Relic', 'Banner', 'Icon'] }),
    )
  })

  it('credits nothing to a change that leaves the value as it is', () => {
    expect(withGrantedCharacteristics(wounds('3'), [grant({ changes: [{ kind: 'wounds', set: 3 }] })], 'Terminator', '')).toEqual(
      wounds('3'),
    )
  })

  it('leaves a characteristic that prints no number as printed', () => {
    const values = [{ name: 'M', value: '-' }]
    expect(withGrantedCharacteristics(values, [grant({ changes: [{ kind: 'movement', add: 2 }] })], 'Bastion', '')).toEqual(values)
  })
})
