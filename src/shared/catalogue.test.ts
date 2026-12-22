import { describe, expect, it } from 'vitest'
import {
  contextualAbilityNamesIn,
  fieldedWoundsOf,
  type GrantedCharacteristics,
  modelLinesOf,
  toughnessOf,
  withGrantedCharacteristics,
} from './catalogue'
import { datasheetFixture } from '../core/datasheet.fixtures'
import { ability, bookOf } from '../server/catalogue.fixtures'
import { MODEL_LINES_MAX } from '../core/commands'
import { vsPickFacts } from './vsDataLegality'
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

    // Without a semicolon, the "and" of one choice's name reads like the "and" between two choices.
    it('are nothing where the unit takes up to 2 of one choice with "and" in its name', () => {
      const bundle = [{ name: 'Holy fire and Plasma gun', count: 1 }]
      const sheet = datasheetFixture({ wargearOptions: ['The unit can take up to 2 of Holy fire and Plasma gun.'] })
      expect(modelLinesOf(troopers, bundle, 5, sheet)).toBeUndefined()
    })

    // A VS pick reads a card only by the VS Data records its IDs join, which hold no wargear a unit has, never by the
    // facts recorded for the card's words; a catalogue pick keeps reading those until M3 migrates it.
    it('read the card’s recorded words for a catalogue pick, but not for a VS pick', () => {
      const words = textToken({ file: '0123abcd', transform: 'prose', hash: '0123456789abcdef' })
      const sheet = datasheetFixture({ wargearOptions: [words] })
      const textFacts = new Map([[factsKey(words), { unitHeldWargear: ['Signal drone'] }]])
      expect({
        catalogue: modelLinesOf(troopers, wargear, 5, sheet, textFacts),
        vs: modelLinesOf(troopers, wargear, 5, sheet, vsPickFacts({}, sheet.id))?.length,
      }).toEqual({ catalogue: undefined, vs: 2 })
    })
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

  // A Crucible Exalted Champion's catalogue line is "Exalted Champion (Crucible)"; VS Data's bearer is its Exalted Champion.
  it('is the bearer’s on a line that alone stands for its bearers, whatever the catalogue names it', () => {
    const armour = grant({
      source: 'Terminator',
      changes: [{ kind: 'wounds', set: 5, bearerOnly: true }],
      bearers: ['Exalted Champion'],
      bearerIds: ['vs-champion'],
    })
    const line = { models: ['vs-champion'], values: {}, alone: ['vs-champion'] }
    expect(withGrantedCharacteristics(wounds('4'), [armour], 'Exalted Champion (Crucible)', '', line)).toEqual(
      wounds('5', { baseValue: '4', modifiers: ['Terminator'] }),
    )
    expect(
      withGrantedCharacteristics(wounds('4'), [armour], 'Exalted Champion (Crucible)', '', { models: ['vs-champion'], values: {} }),
    ).toEqual(wounds('4'))
    expect(
      withGrantedCharacteristics(wounds('4'), [armour], 'Exalted Champion (Crucible)', '', {
        models: ['vs-champion', 'vs-other'],
        values: {},
        alone: ['vs-champion', 'vs-other'],
      }),
    ).toEqual(wounds('4'))
  })

  // A "Terminator w/ Storm Shield" line beside a "Terminator" one shares VS Data's Terminator but stands for none of them.
  it('is never the bearer’s by ID on a line that stands for none of its models, or prints their value apart', () => {
    const halo = grant({
      source: 'Iron Halo',
      ability: 'Iron Halo',
      piece: 'Iron Halo',
      changes: [{ kind: 'wounds', set: 5, bearerOnly: true }],
      bearers: ['Terminator'],
      bearerIds: ['vs-terminator'],
    })
    const line = { models: ['vs-terminator'], values: {}, alone: [] }
    expect(withGrantedCharacteristics(wounds('4'), [halo], 'Terminator w/ Storm Shield', '', line)).toEqual(wounds('4'))
    const apart = { models: ['vs-terminator'], values: { wounds: '3' }, alone: ['vs-terminator'] }
    expect(withGrantedCharacteristics(wounds('4'), [halo], 'Terminator (Relic)', '', apart)).toEqual(wounds('4'))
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

describe('the ability names pricing reads off a unit in its list', () => {
  it('are its visible ability profiles: its own, its info groups’, and those it links from the library under the link’s name', () => {
    const book = bookOf({
      sharedProfiles: [
        ability('library-ability', 'Library name'),
        ability('plain-ability', 'Plain'),
        ability('hidden-target', 'Hidden link'),
      ],
      sharedInfoGroups: [
        { id: 'library-group', profiles: [ability('library-grouped', 'Grouped in library')] },
        { id: 'hidden-library-group', hidden: true, profiles: [ability('hidden-library-grouped', 'Hidden in library')] },
      ],
      selectionEntries: [
        {
          id: 'unit',
          name: 'Unit',
          type: 'unit',
          profiles: [
            { id: 'unit-profile', name: 'Trooper', typeName: 'Unit' },
            ability('own', 'Own'),
            { ...ability('hidden-own', 'Hidden own'), hidden: true },
          ],
          infoGroups: [
            { id: 'group', profiles: [ability('grouped', 'Grouped')] },
            { id: 'hidden-group', hidden: true, profiles: [ability('hidden-grouped', 'Hidden group')] },
          ],
          infoLinks: [
            { id: 'renamed-link', targetId: 'library-ability', name: 'Renamed', type: 'profile' },
            { id: 'plain-link', targetId: 'plain-ability', type: 'profile' },
            { id: 'hidden-link', targetId: 'hidden-target', name: 'Hidden link', type: 'profile', hidden: true },
            { id: 'group-link', targetId: 'library-group', type: 'infoGroup' },
            { id: 'hidden-group-link', targetId: 'hidden-library-group', type: 'infoGroup' },
            { id: 'dangling-link', targetId: 'missing', type: 'profile' },
          ],
        },
      ],
    })
    // With no place in the list, the unit is read at its default selection.
    expect(contextualAbilityNamesIn(book, 'cat', 'unit', { selections: [] }).toSorted()).toEqual([
      'Grouped',
      'Grouped in library',
      'Own',
      'Plain',
      'Renamed',
    ])
  })

  // Pricing reads the abilities a unit gains apart from its own datasheet's, as VS Data's core abilities stand for those.
  it('leave out the unit’s own rules without them, keeping its wargear’s and a rule only this list links', () => {
    const book = bookOf({
      sharedRules: ['Scouts', 'Infiltrators'].map((name) => ({ id: name.toLowerCase(), name, description: `${name} rule.` })),
      selectionEntries: [
        {
          id: 'unit',
          name: 'Unit',
          type: 'unit',
          profiles: [ability('own', 'Own')],
          infoLinks: [
            { id: 'scouts-link', targetId: 'scouts', name: 'Scouts', type: 'rule' },
            {
              id: 'infiltrators-link',
              targetId: 'infiltrators',
              name: 'Infiltrators',
              type: 'rule',
              hidden: true,
              modifiers: [
                {
                  type: 'set',
                  field: 'hidden',
                  value: false,
                  conditions: [{ type: 'atLeast', value: 1, field: 'selections', scope: 'roster', childId: 'condition' }],
                },
              ],
            },
          ],
          selectionEntries: [{ id: 'gear', name: 'Gear', type: 'upgrade', profiles: [ability('gear-ability', 'Gear ability')] }],
        },
        { id: 'condition', name: 'Condition', type: 'upgrade' },
      ],
    })
    const context = { selections: [{ id: 'unit', selections: [{ id: 'gear' }] }, { id: 'condition' }], unitSelectionIndex: 0 }
    expect(contextualAbilityNamesIn(book, 'cat', 'unit', context).toSorted()).toEqual(['Gear ability', 'Infiltrators', 'Own', 'Scouts'])
    expect(contextualAbilityNamesIn(book, 'cat', 'unit', context, { ownRules: false }).toSorted()).toEqual(['Gear ability', 'Infiltrators'])
  })

  it('hold a rule a modifier adds to the unit outright, unless the rule is hidden', () => {
    const book = bookOf({
      sharedRules: [
        { id: 'scouts', name: 'Scouts 6"', description: 'Scouts rule.' },
        { id: 'secret', name: 'Secret', description: 'Secret rule.', hidden: true },
      ],
      selectionEntries: [
        {
          id: 'unit',
          name: 'Unit',
          type: 'unit',
          modifiers: [
            { type: 'add', field: 'add-info', value: 'scouts' },
            { type: 'add', field: 'add-info', value: 'secret' },
          ],
        },
      ],
    })
    expect(contextualAbilityNamesIn(book, 'cat', 'unit', { selections: [{ id: 'unit' }], unitSelectionIndex: 0 })).toEqual(['Scouts 6"'])
  })
})
