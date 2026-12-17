import { describe, expect, it } from 'vitest'
import {
  contextualAbilityNamesIn,
  datasheetIn,
  datasheetSearchFieldsIn,
  fieldedWoundsOf,
  type GrantedCharacteristics,
  keywordsIn,
  modelLinesOf,
  offeredPicksIn,
  toughnessOf,
  withGrantedCharacteristics,
} from './catalogue'
import { datasheetFixture } from '../core/datasheet.fixtures'
import type { Modifier } from '../core/catalogue'
import { ability, bookOf, bookWithFacts, shelfOf } from '../server/catalogue.fixtures'
import { MODEL_LINES_MAX } from '../core/commands'
import { battleSizeSelection } from '../core/evaluate'
import { buildUnit } from '../core/roster'
import { vsPickFacts, vsRosterData } from './vsDataLegality'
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

describe('the picks a unit offers its army as the battle begins', () => {
  const insertion = 'Pick one GRAVIS or PHOBOS unit: it has Deep Strike.'
  const homer = 'Pick one TERMINATOR unit: it has Deep Strike.'
  const deepStrikeFor = (...recipientKeywords: string[]) => ({
    grants: { abilities: [{ ability: 'Deep Strike', to: 'unit', picked: { count: 1 }, conditional: true, recipientKeywords }] },
  })
  const book = bookWithFacts(
    {
      selectionEntries: [
        {
          id: 'captain',
          name: 'Captain',
          type: 'unit',
          profiles: [{ ...ability('insertion', 'Thunderhawk Insertion'), characteristics: [{ name: 'Description', $text: insertion }] }],
          // An optional choice that starts on the Beacon, as a card prints its default wargear.
          selectionEntryGroups: [
            {
              id: 'wargear',
              name: 'Wargear',
              defaultSelectionEntryId: 'beacon',
              constraints: [{ id: 'wargear-max', type: 'max', value: 1, field: 'selections', scope: 'parent' }],
              selectionEntries: [
                {
                  id: 'beacon',
                  name: 'Beacon',
                  type: 'upgrade',
                  profiles: [{ ...ability('homer', 'Teleport Homer'), characteristics: [{ name: 'Description', $text: homer }] }],
                },
                { id: 'chainsword', name: 'Chainsword', type: 'upgrade' },
              ],
            },
          ],
        },
      ],
    },
    { [insertion]: deepStrikeFor('GRAVIS', 'PHOBOS'), [homer]: deepStrikeFor('TERMINATOR') },
  )
  const fromInsertion = { rule: 'Thunderhawk Insertion', grant: { ability: 'Deep Strike', recipients: ['GRAVIS', 'PHOBOS'], count: 1 } }
  const fromHomer = { rule: 'Teleport Homer', grant: { ability: 'Deep Strike', recipients: ['TERMINATOR'], count: 1 } }

  it('are those its abilities and its default wargear offer, each under the ability offering it', () => {
    expect(offeredPicksIn(book, 'cat', 'captain', { selections: [] })).toEqual([fromInsertion, fromHomer])
  })

  it('are those of the wargear the list takes, at the unit’s place in it', () => {
    // Pricing puts the battle size before the units, so a unit's place is not the list's first.
    const taking = (piece: string) => [
      battleSizeSelection(book.index, 2000)!,
      buildUnit('captain', book.index, undefined, { wargear: piece })!.selection,
    ]
    expect(offeredPicksIn(book, 'cat', 'captain', { selections: taking('chainsword'), unitSelectionIndex: 1 })).toEqual([fromInsertion])
    expect(offeredPicksIn(book, 'cat', 'captain', { selections: taking('beacon'), unitSelectionIndex: 1 })).toEqual([
      fromInsertion,
      fromHomer,
    ])
  })
})

describe('what a datasheet is found by', () => {
  const book = bookOf({
    sharedRules: [{ id: 'scouts', name: 'Scouts', description: 'Scouts rule.' }],
    selectionEntries: [
      {
        id: 'unit',
        name: 'Unit',
        type: 'unit',
        profiles: [
          ability('own', 'Own'),
          {
            id: 'rifle',
            name: 'Rifle',
            typeName: 'Ranged Weapons',
            characteristics: [
              { name: 'Range', $text: '24"' },
              { name: 'Keywords', $text: 'Assault' },
            ],
          },
          { id: 'blade', name: 'Blade', typeName: 'Melee Weapons', characteristics: [{ name: 'Keywords', $text: 'Lethal Hits' }] },
        ],
        infoLinks: [{ id: 'scouts-link', targetId: 'scouts', name: 'Scouts', type: 'rule' }],
        infoGroups: [{ id: 'notes', profiles: [ability('prose', 'Prose')] }],
        selectionEntries: [{ id: 'gear', name: 'Gear', type: 'upgrade', profiles: [ability('gear-ability', 'Gear ability')] }],
      },
    ],
  })

  it('names only the keywords its weapons print', () => {
    expect(datasheetSearchFieldsIn(book, 'cat', 'unit')?.weaponKeywords).toEqual(['Assault', 'Lethal Hits'])
  })

  it('says what its datasheet and wargear abilities do only when asked for their effects', () => {
    expect(datasheetSearchFieldsIn(book, 'cat', 'unit')).not.toHaveProperty('abilityDescriptions')
    expect(
      datasheetSearchFieldsIn(book, 'cat', 'unit', true)?.abilityDescriptions?.toSorted((one, other) => one.name.localeCompare(other.name)),
    ).toEqual([
      { name: 'Gear ability', description: 'Gear ability text' },
      { name: 'Own', description: 'Own text' },
    ])
  })
})

describe('the weapon keyword rules a datasheet explains', () => {
  const rule = (name: string, more = {}) => ({ id: name.toLowerCase().replaceAll(' ', '-'), name, description: `${name} rule.`, ...more })
  const book = bookOf({
    sharedRules: [rule('Deep Strike'), rule('Stealth'), rule('Secret', { hidden: true }), rule('Torrent')],
    selectionEntries: [
      {
        id: 'unit',
        name: 'Unit',
        type: 'unit',
        infoLinks: [
          { id: 'deep-strike-link', targetId: 'deep-strike', name: 'Deep Strike', type: 'rule' },
          { id: 'stealth-link', targetId: 'stealth', name: 'Stealth', type: 'rule', hidden: true },
          { id: 'secret-link', targetId: 'secret', name: 'Secret', type: 'rule' },
        ],
        selectionEntries: [
          {
            id: 'flamer',
            name: 'Flamer',
            type: 'upgrade',
            infoLinks: [{ id: 'torrent-link', targetId: 'torrent', name: 'Torrent', type: 'rule' }],
          },
        ],
      },
    ],
  })
  const named = (rules: readonly { name: string }[] | undefined) => rules?.map((entry) => entry.name).toSorted()

  it('are the described rules it and its wargear link, though a wargear’s rule is no ability of the unit', () => {
    const sheet = datasheetIn(book, 'cat', 'unit')
    expect(sheet?.keywordRules).toContainEqual({ name: 'Torrent', description: 'Torrent rule.' })
    expect(named(sheet?.keywordRules)).toEqual(['Deep Strike', 'Torrent'])
    expect(named(sheet?.abilities)).toEqual(['Deep Strike'])
  })
})

describe('the core abilities a datasheet shows from the rules granting them', () => {
  const mantle = 'This unit has the Stealth ability, and while a Warden leads it, the Feel No Pain 5+ ability.'
  const veil = 'While this model leads a unit, that unit has the Feel No Pain 5+ ability.'
  const stances = 'Pick Shield Wall: this model has the Feel No Pain 5+ ability.'
  const alone = 'This model has the Lone Operative ability.'
  const prose = (id: string, name: string, text: string) => ({
    ...ability(id, name),
    characteristics: [{ name: 'Description', $text: text }],
  })
  const core = (id: string, targetId: string, name: string) => ({
    id,
    name: 'Core',
    infoLinks: [{ id: `${id}-link`, targetId, name, type: 'rule' as const }],
  })
  const book = bookWithFacts(
    {
      sharedRules: [
        { id: 'feel-no-pain', name: 'Feel No Pain', description: 'Roll when a model would lose a wound.' },
        { id: 'stealth', name: 'Stealth', description: 'Ranged attacks against this unit are harder to hit.' },
      ],
      selectionEntries: [
        {
          id: 'warden',
          name: 'Warden',
          type: 'model',
          profiles: [
            prose('mantle', 'Mantle', mantle),
            prose('veil', 'Veil', veil),
            prose('stances', 'Stances', stances),
            prose('lone-operative', 'Lone Operative', alone),
          ],
          infoGroups: [core('warden-core', 'feel-no-pain', 'Feel No Pain 5+*')],
        },
        { id: 'guard', name: 'Guard', type: 'unit', infoGroups: [core('guard-core', 'stealth', 'Stealth')] },
      ],
    },
    {
      [mantle]: {
        grants: {
          abilities: [
            { ability: 'Stealth', to: 'unit', named: true },
            { ability: 'Feel No Pain 5+', to: 'unit', conditional: true },
          ],
        },
      },
      [veil]: { grants: { abilities: [{ ability: 'Feel No Pain 5+', to: 'unit', whileAttached: true, conditional: true }] } },
      [stances]: {
        grants: { abilities: [{ ability: 'Feel No Pain 5+', to: 'bearer', named: true, option: 'Shield Wall', conditional: true }] },
      },
      [alone]: { grants: { abilities: [{ ability: 'Lone Operative', to: 'bearer', named: true }] } },
    },
  )
  const abilitiesOf = (entryId: string, selections: { id: string }[], companions: number[] = []) =>
    datasheetIn(book, 'cat', entryId, { selections, unitSelectionIndex: 0, companions })?.abilities
  const coreOf = (entryId: string, selections: { id: string }[], companions: number[] = []) =>
    abilitiesOf(entryId, selections, companions)?.filter((shown) => shown.kind === 'core')

  it('keep the core rule a unit links over the same ability its leader grants, and its leader’s bearer-only grants off it', () => {
    // Mantle and Veil give the same Feel No Pain only while their rule applies, so one chip names both.
    expect(coreOf('guard', [{ id: 'guard' }, { id: 'warden' }], [1])).toEqual([
      { id: 'guard-core-link', name: 'Stealth', description: 'Ranged attacks against this unit are harder to hit.', kind: 'core' },
      {
        id: 'granted:mantle:veil',
        name: 'Feel No Pain 5+',
        source: 'Mantle, Veil',
        description: null,
        kind: 'core',
        condition: 'while Mantle or Veil applies',
      },
    ])
  })

  it('show a grant under one of a rule’s options in place of the asterisked rule linked for it, with that rule’s words', () => {
    const shown = abilitiesOf('warden', [{ id: 'warden' }])
    expect(shown?.filter((granted) => granted.name.endsWith('*'))).toEqual([
      {
        id: 'granted:stances',
        name: 'Feel No Pain 5+*',
        source: 'Stances',
        description: 'Roll when a model would lose a wound.',
        kind: 'core',
        condition: 'while Shield Wall is chosen',
      },
    ])
    // A rule granting the ability it is named for is shown once, as the rule itself.
    expect(shown?.filter((own) => own.name === 'Lone Operative').map(({ id, kind }) => ({ id, kind }))).toEqual([
      { id: 'lone-operative', kind: 'datasheet' },
    ])
  })
})

describe('an Enhancement a unit takes from a shared list', () => {
  const book = bookOf({
    sharedSelectionEntryGroups: [
      {
        id: 'enhancements',
        name: 'Enhancements',
        constraints: [{ id: 'enhancement-max', type: 'max', value: 1, field: 'selections', scope: 'parent' }],
        selectionEntries: [{ id: 'keen-eye', name: 'Keen Eye', type: 'upgrade', profiles: [ability('hunters-sight', 'Hunter’s Sight')] }],
      },
    ],
    selectionEntries: [
      {
        id: 'bearer',
        name: 'Bearer',
        type: 'model',
        profiles: [ability('own', 'Own')],
        entryLinks: [{ id: 'bearer-enhancements', name: 'Enhancements', targetId: 'enhancements', type: 'selectionEntryGroup' }],
      },
    ],
  })

  // The choice prints the Enhancement's words, so the sheet keeps its abilities apart for the simulator.
  it('keeps its abilities apart from the unit’s, under the Enhancement’s name', () => {
    const bearer = buildUnit('bearer', book.index, undefined, { 'bearer-enhancements': 'keen-eye' })!.selection
    const sheet = datasheetIn(book, 'cat', 'bearer', { selections: [bearer], unitSelectionIndex: 0 })
    expect(sheet?.abilities.map((shown) => shown.name)).toEqual(['Own'])
    expect(sheet?.enhancements).toEqual([
      { id: 'hunters-sight', name: 'Hunter’s Sight', source: 'Keen Eye', description: 'Hunter’s Sight text', kind: 'upgrade' },
    ])
  })
})

describe('a deployment ability a unit’s own rule says it has', () => {
  const text = 'This unit has the Scouts 6" ability.'
  const unit = (id: string, modifiers: Modifier[] = []) => ({
    id,
    name: id,
    type: 'unit' as const,
    profiles: [{ ...ability(`${id}-rule`, 'Forward Scouts'), characteristics: [{ name: 'Description', $text: text }] }],
    modifiers,
  })
  const book = bookWithFacts(
    {
      sharedRules: [{ id: 'scouts-6', name: 'Scouts 6"', description: 'Make a Scout move of up to 6".' }],
      selectionEntries: [
        unit('plain'),
        // The book adds the rule itself only under a condition, so the prose alone does not give it.
        unit('gated', [
          {
            type: 'add',
            field: 'add-info',
            value: 'scouts-6',
            conditions: [{ type: 'atLeast', value: 1, field: 'selections', scope: 'roster', childId: 'beacon' }],
          },
        ]),
        { id: 'beacon', name: 'Beacon', type: 'upgrade' },
      ],
    },
    { [text]: { grants: { abilities: [{ ability: 'Scouts 6"', to: 'unit' }] } } },
  )
  const names = (entryId: string) =>
    datasheetIn(book, 'cat', entryId, { selections: [{ id: entryId }], unitSelectionIndex: 0 })?.abilities.map((shown) => shown.name)

  it('is held from the prose, unless the book adds the rule only under a condition the list does not meet', () => {
    expect(names('plain')).toContain('Scouts 6"')
    expect(names('gated')).not.toContain('Scouts 6"')
  })
})

describe('an ability profile a datasheet links hidden', () => {
  it('shows where a roster condition decides whether it is hidden, as a Weirdboy’s powers', () => {
    const book = bookOf({
      sharedProfiles: [ability('powers', 'Waaagh! Energy')],
      selectionEntries: [
        {
          id: 'weirdboy',
          name: 'Weirdboy',
          type: 'model',
          infoLinks: [
            {
              id: 'powers-link',
              targetId: 'powers',
              type: 'profile',
              hidden: true,
              modifiers: [
                {
                  type: 'set',
                  field: 'hidden',
                  value: false,
                  conditions: [{ type: 'atLeast', value: 1, field: 'selections', scope: 'roster', childId: 'warboss' }],
                },
              ],
            },
          ],
        },
      ],
    })
    expect(datasheetIn(book, 'cat', 'weirdboy')?.abilities.map((shown) => shown.name)).toEqual(['Waaagh! Energy'])
  })
})

describe('the weapon abilities a Detachment gives the units of its list', () => {
  const assault = 'Vehicles in this army gain Assault on their guns.'
  const lance = 'Vehicles in this army gain Lance on their claws.'
  const precision = 'Vehicles in this army gain Precision on their guns.'
  const cover = 'Vehicles in this army gain Ignores Cover on their guns.'
  const toVehicles = (weaponAbility: string, attacks: string) => ({
    weaponAbilities: [{ ability: weaponAbility, attacks: [attacks], to: 'army', keywords: ['VEHICLE'] }],
  })
  const walker = {
    id: 'walker',
    name: 'Walker',
    type: 'unit' as const,
    categoryLinks: [{ id: 'walker-vehicle', targetId: 'vehicle', name: 'Vehicle' }],
    profiles: [
      {
        id: 'walker-gun',
        name: 'Gun',
        typeName: 'Ranged Weapons',
        characteristics: [
          { name: 'A', $text: '2' },
          { name: 'Keywords', $text: 'Heavy' },
        ],
      },
      { id: 'walker-claw', name: 'Claw', typeName: 'Melee Weapons', characteristics: [{ name: 'A', $text: '3' }] },
    ],
  }
  const book = bookWithFacts(
    {
      categoryEntries: [{ id: 'vehicle', name: 'Vehicle' }],
      sharedRules: [
        { id: 'assault-rule', name: 'Assault Creed', description: assault },
        { id: 'precision-rule', name: 'Precision Creed', description: precision },
        { id: 'cover-rule', name: 'Cover Creed', description: cover, hidden: true },
      ],
      sharedSelectionEntries: [
        {
          id: 'detachment',
          name: 'Detachment',
          type: 'upgrade',
          selectionEntryGroups: [
            {
              id: 'detachments',
              name: 'Detachment',
              selectionEntries: [
                // VS Data defines this one, so the book's words for it give nothing.
                {
                  id: 'rite',
                  name: 'Rite Host',
                  type: 'upgrade',
                  infoLinks: [{ id: 'rite-assault-link', name: 'Assault Creed', type: 'rule', targetId: 'assault-rule' }],
                },
                {
                  id: 'creed',
                  name: 'Creed Host',
                  type: 'upgrade',
                  infoLinks: [
                    { id: 'assault-link', name: 'Assault Creed', type: 'rule', targetId: 'assault-rule' },
                    { id: 'precision-link', name: 'Precision Creed', type: 'rule', targetId: 'precision-rule', hidden: true },
                    { id: 'cover-link', name: 'Cover Creed', type: 'rule', targetId: 'cover-rule' },
                  ],
                  rules: [{ id: 'lance-rule', name: 'Lance Creed', description: lance }],
                },
              ],
            },
          ],
        },
      ],
      selectionEntries: [walker],
    },
    {
      [assault]: toVehicles('ASSAULT', 'ranged'),
      [lance]: toVehicles('LANCE', 'melee'),
      [precision]: toVehicles('PRECISION', 'ranged'),
      [cover]: toVehicles('IGNORES COVER', 'ranged'),
    },
  )
  const vsRoster = vsRosterData(
    {
      release: 'test',
      rulesVersion: { edition: '11th', update: 'test' },
      unavailable: [],
      points: [],
      definitions: {
        faction: { host: { name: 'Host', data: { formatVersion: 2 } } },
        detachment: { 'host.rite': { name: 'Rite Host', data: { formatVersion: 2, faction: 'host', rules: ['host.rite.vow'] } } },
      },
    },
    { books: { cat: 'host' }, detachments: { rite: 'host.rite' }, units: {}, enhancements: {} },
    null,
    () => undefined,
  )
  const loaded = {
    ...book,
    vsRoster: {
      ...vsRoster,
      facts: {
        'ability:host.rite.vow': {
          weaponGrants: [
            { keyword: 'Lethal Hits', recipients: 'VEHICLE', profileTypes: ['Ranged Weapons'] },
            { keyword: 'Sustained Hits 1', recipients: 'VEHICLE', profileTypes: ['Melee Weapons'] },
          ],
        },
      },
      abilities: { records: { byId: {}, bySheet: {} }, names: { 'host.rite.vow': 'Vow' } },
    },
  } as typeof book
  // Each of the walker's weapons with its characteristics, and the rules that changed them in brackets.
  const weaponsOf = (detachmentId: string) =>
    datasheetIn(loaded, 'cat', 'walker', { selections: [{ id: detachmentId }, { id: 'walker' }], unitSelectionIndex: 1 })?.profiles.map(
      ({ name, values }) =>
        `${name}: ${values.map(({ value, modifiers }) => (modifiers?.length ? `${value} (${modifiers.join(', ')})` : value)).join(', ')}`,
    )

  it('gives each weapon type of a unit holding its keywords what VS Data says its rule gives, not what the book says', () =>
    expect(weaponsOf('rite')).toEqual(['Gun: 2, Heavy, Lethal Hits (Vow)', 'Claw: 3, Sustained Hits 1 (Vow)']))

  it('reads a Detachment VS Data does not define by the rules the book shows it', () =>
    expect(weaponsOf('creed')).toEqual(['Gun: 2, Heavy, Assault (Assault Creed)', 'Claw: 3, Lance (Lance Creed)']))
})
