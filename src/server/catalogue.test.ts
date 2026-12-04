import { describe, expect, it } from 'vitest'
import { abilityNamesIn, datasheetIn, datasheetSearchFieldsIn, datasheetViewsIn, unitBattleDetailsIn, woundsOf } from '../shared/catalogue'
import { ability, bookOf, card, categories, shelfOf, withCards } from './catalogue.fixtures'
import type { SelectionEntry } from '../core/catalogue'
import type { Selection } from '../core/evaluate'
import type { RosterPick } from '../core/roster'
import { vsRosterData } from '../shared/vsDataLegality'
import { rosterDatasheetContext } from '../shared/rosterDatasheetContext'
import { rosterDatasheet } from '../shared/rosterReads'
import type { LoadedCatalogue } from '../shared/catalogueIndex'

describe('a datasheet', () => {
  it('reads the printed transport rule for a battle snapshot', () => {
    const book = bookOf({ selectionEntries: [{ id: 'rhino', name: 'Rhino', type: 'model' }] })
    const rule = 'This model has a transport capacity of 12 Adeptus Astartes Infantry models.'
    book.factionContents.set('test-catalogue', withCards('Test catalogue', new Map([['Rhino', card({ transport: rule })]])))

    expect(unitBattleDetailsIn(book, 'cat', ['rhino'])).toEqual([{ entryId: 'rhino', transportRule: rule }])
  })

  it('reads battle details for a library unit through the army that fields it', () => {
    const book = shelfOf(
      {
        name: 'Library',
        library: true,
        selectionEntries: [{ id: 'gun', name: 'Sentry Gun', type: 'unit', categoryLinks: categories('Vehicle') }],
      },
      { name: 'Army', catalogueLinks: [{ targetId: 'cat', importRootEntries: true }] },
    )

    expect(unitBattleDetailsIn(book, 'cat-1', ['gun'])).toEqual([{ entryId: 'gun' }])
  })

  it('links same-named datasheets to their own faction references', () => {
    const book = shelfOf(
      {
        name: 'Alpha',
        selectionEntries: [{ id: 'alpha-unit', name: 'Shared Name', type: 'unit', categoryLinks: categories('Faction: Alpha') }],
      },
      {
        name: 'Beta',
        selectionEntries: [{ id: 'beta-unit', name: 'Shared Name', type: 'unit', categoryLinks: categories('Faction: Beta') }],
      },
    )

    expect(datasheetIn(book, 'cat', 'alpha-unit')?.referenceRoute).toEqual({ catalogueId: 'alpha', slug: 'shared-name' })
    expect(datasheetIn(book, 'cat-1', 'beta-unit')?.referenceRoute).toEqual({ catalogueId: 'beta', slug: 'shared-name' })
  })

  it('links an imported chapter relationship to the canonical Space Marines reference', () => {
    const book = shelfOf(
      {
        name: 'Space Marines',
        selectionEntries: [
          { id: 'eradicators', name: 'Eradicator Squad', type: 'unit', categoryLinks: categories('Faction: Adeptus Astartes') },
        ],
      },
      {
        name: 'Salamanders',
        selectionEntries: [
          {
            id: 'vulkan',
            name: "Vulkan He'stan",
            type: 'model',
            categoryLinks: categories('Faction: Salamanders'),
            infoGroups: [
              {
                id: 'leader',
                name: 'Leader',
                profiles: [
                  {
                    id: 'leader-profile',
                    name: 'Leader',
                    characteristics: [
                      {
                        name: 'Description',
                        $text: 'This model can be attached to the following units:\n■ ERADICATOR SQUAD',
                      },
                    ],
                  },
                ],
              },
            ],
          },
        ],
        catalogueLinks: [{ targetId: 'cat', importRootEntries: true }],
      },
    )

    expect(datasheetIn(book, 'cat-1', 'vulkan')?.attachments).toEqual([
      {
        kind: 'leader',
        name: 'Eradicator Squad',
        entryId: 'eradicators',
        route: { catalogueId: 'space-marines', slug: 'eradicator-squad' },
      },
    ])
    expect(datasheetIn(book, 'cat-1', 'eradicators')?.referenceRoute).toEqual({
      catalogueId: 'space-marines',
      slug: 'eradicator-squad',
    })
  })

  describe('joined only through an association', () => {
    const book = () =>
      bookOf({
        categoryEntries: [{ id: 'command-category', name: 'Command Squad' }],
        selectionEntries: [
          {
            id: 'ogryn',
            name: 'Ogryn Bodyguard',
            type: 'model',
            associations: [
              {
                name: 'Loyal Protector',
                childId: 'unit',
                action: 'group',
                min: 1,
                conditions: [{ type: 'instanceOf', value: 1, field: 'selections', scope: 'self', childId: 'command-category' }],
              },
            ],
          },
          {
            id: 'command',
            name: 'Cadian Command Squad',
            type: 'unit',
            categoryLinks: [{ id: 'command-link', name: 'Command Squad', targetId: 'command-category' }],
          },
        ],
      })

    it('lists its targets on its own datasheet', () => {
      expect(datasheetIn(book(), 'cat', 'ogryn')?.attachments.map(({ kind, name }) => ({ kind, name }))).toEqual([
        { kind: 'support', name: 'Cadian Command Squad' },
      ])
    })

    it('lists it as a supporter on its target', () => {
      expect(datasheetIn(book(), 'cat', 'command')?.supporters.map(({ name }) => name)).toEqual(['Ogryn Bodyguard'])
    })
  })

  it('links an imported datasheet without a faction category to its defining book', () => {
    const book = shelfOf(
      { name: 'Space Marines', selectionEntries: [{ id: 'intercessors', name: 'Intercessor Squad', type: 'unit' }] },
      { name: 'Blood Angels', catalogueLinks: [{ targetId: 'cat', importRootEntries: true }] },
    )

    expect(datasheetIn(book, 'cat-1', 'intercessors')?.referenceRoute).toEqual({
      catalogueId: 'space-marines',
      slug: 'intercessor-squad',
    })
  })

  it('collects model, weapon, ability and keyword display data', () => {
    const book = bookOf({
      selectionEntries: [
        {
          id: 'squad',
          name: 'Squad',
          type: 'unit',
          categoryLinks: categories('Infantry', 'Battleline'),
          profiles: [{ id: 'unit', name: 'Squad', typeName: 'Unit', characteristics: [{ name: 'T', $text: '4' }] }],
          selectionEntries: [
            {
              id: 'gun',
              name: 'Rifle',
              type: 'upgrade',
              profiles: [{ id: 'weapon', name: 'Rifle', typeName: 'Ranged Weapons', characteristics: [{ name: 'A', $text: '2' }] }],
            },
          ],
        },
      ],
    })
    expect(datasheetIn(book, 'cat', 'squad')).toMatchObject({
      name: 'Squad',
      points: 0,
      keywords: ['Battleline', 'Infantry'],
      profiles: [
        { name: 'Squad', type: 'Unit', values: [{ name: 'T', value: '4' }] },
        { name: 'Rifle', type: 'Ranged Weapons', values: [{ name: 'A', value: '2' }] },
      ],
    })
  })

  it('prints a keyword the list grants, and not one the data keeps for its own bookkeeping', () => {
    const book = bookOf({
      categoryEntries: [
        { id: 'deathwing', name: 'Deathwing' },
        { id: 'marker', name: 'Damage Dx Weapon', hidden: true },
      ],
      selectionEntries: [
        {
          id: 'chaplain',
          name: 'Chaplain in Terminator Armour',
          type: 'model',
          categoryLinks: [{ id: 'link', targetId: 'character', name: 'Character' }],
          modifiers: [
            { type: 'add', field: 'category', value: 'deathwing' },
            { type: 'add', field: 'category', value: 'marker' },
          ],
        },
      ],
    })

    expect(datasheetIn(book, 'cat', 'chaplain')?.keywords).toEqual(['Character', 'Deathwing'])
  })

  it('leaves out a bookkeeping keyword the datasheet writes for itself', () => {
    // The marker is on the datasheet rather than granted to it, and the attachment
    // markers the game system writes are the same shape. Reading the link instead of
    // the category it points at printed Leader on 718 datasheets.
    const book = bookOf({
      categoryEntries: [
        { id: 'infantry', name: 'Infantry' },
        { id: 'marker', name: 'Leader', hidden: true },
      ],
      selectionEntries: [
        {
          id: 'captain',
          name: 'Captain',
          type: 'model',
          categoryLinks: [
            { id: 'first', targetId: 'infantry', name: 'Infantry' },
            { id: 'second', targetId: 'marker', name: 'Leader' },
          ],
        },
      ],
    })

    expect(datasheetIn(book, 'cat', 'captain')?.keywords).toEqual(['Infantry'])
  })

  it('gives a keyword only to the models that link it, even when the unit links it too', () => {
    const link = (id: string, name: string) => ({ id: `${id}-${name}`, targetId: name.toLowerCase(), name })
    const model = (id: string, name: string, keywords: string[]) => ({
      id,
      name,
      type: 'model' as const,
      constraints: [{ id: `${id}-min`, type: 'min' as const, value: 1, field: 'selections', scope: 'parent' }],
      categoryLinks: keywords.map((keyword) => link(id, keyword)),
    })
    const book = bookOf({
      categoryEntries: ['Infantry', 'Character', 'Officer'].map((name) => ({ id: name.toLowerCase(), name })),
      selectionEntries: [
        {
          id: 'squad',
          name: 'Command Squad',
          type: 'unit',
          categoryLinks: [link('squad', 'Infantry'), link('squad', 'Character')],
          selectionEntries: [model('commander', 'Commander', ['Character', 'Officer']), model('veteran', 'Veteran', [])],
        },
      ],
    })

    expect(datasheetIn(book, 'cat', 'squad')?.modelKeywords).toEqual([{ models: ['Commander'], keywords: ['Character', 'Officer'] }])
  })

  it('shows duplicate available profiles once', () => {
    const profile = (id: string, name = 'Storm bolter') => ({
      id,
      name,
      typeName: 'Ranged Weapons',
      characteristics: [{ name: 'A', $text: '2' }],
    })
    const book = bookOf({
      selectionEntries: [
        {
          id: 'squad',
          name: 'Squad',
          type: 'unit',
          selectionEntries: [
            { id: 'first-bolter', name: 'Storm bolter', type: 'upgrade', profiles: [profile('first-profile')] },
            { id: 'second-bolter', name: 'Storm Bolter', type: 'upgrade', profiles: [profile('second-profile', 'Storm Bolter')] },
          ],
        },
      ],
    })

    expect(datasheetIn(book, 'cat', 'squad')?.profiles.map(({ name }) => name)).toEqual(['Storm bolter'])
  })

  it('shows only weapons carried by the selected unit when roster context is present', () => {
    const book = bookOf({
      selectionEntries: [
        {
          id: 'captain',
          name: 'Captain',
          type: 'unit',
          selectionEntries: [
            {
              id: 'blade-entry',
              name: 'Blade',
              type: 'upgrade',
              profiles: [{ id: 'blade', name: 'Blade', typeName: 'Melee Weapons', characteristics: [{ name: 'S', $text: '5' }] }],
            },
            {
              id: 'spear-entry',
              name: 'Spear',
              type: 'upgrade',
              profiles: [{ id: 'spear', name: 'Spear', typeName: 'Melee Weapons', characteristics: [{ name: 'S', $text: '6' }] }],
            },
          ],
        },
      ],
    })
    const context = { selections: [{ id: 'captain', selections: [{ id: 'blade-entry', count: 1 }] }], unitSelectionIndex: 0 }
    expect(datasheetIn(book, 'cat', 'captain', context)?.profiles.map((profile) => profile.name)).toEqual(['Blade'])
  })

  it('counts shared alternate weapon profiles across every model group', () => {
    const book = bookOf({
      selectionEntries: [
        {
          id: 'squad',
          name: 'Squad',
          type: 'unit',
          selectionEntries: ['leader', 'troopers'].map((id) => ({
            id,
            name: id,
            type: 'model' as const,
            entryLinks: [{ id: `${id}-blade`, name: 'Blade', type: 'selectionEntry' as const, targetId: 'blade' }],
          })),
        },
      ],
      sharedSelectionEntries: [
        {
          id: 'blade',
          name: 'Blade',
          type: 'upgrade',
          collective: true,
          profiles: ['strike', 'sweep'].map((mode) => ({
            id: mode,
            name: `➤ Blade - ${mode}`,
            typeName: 'Melee Weapons',
            characteristics: [{ name: 'A', $text: '2' }],
          })),
        },
      ],
    })
    const context = {
      selections: [
        {
          id: 'squad',
          selections: [
            { id: 'leader', count: 1, selections: [{ id: 'leader-blade', count: 1 }] },
            { id: 'troopers', count: 2, selections: [{ id: 'troopers-blade', count: 2 }] },
          ],
        },
      ],
      unitSelectionIndex: 0,
    }
    expect(datasheetIn(book, 'cat', 'squad', context)?.profiles.map(({ name, count }) => ({ name, count }))).toEqual([
      { name: '➤ Blade - strike', count: 3 },
      { name: '➤ Blade - sweep', count: 3 },
    ])
  })

  it('uses the carried wargear quantity for weapon profiles', () => {
    const book = bookOf({
      selectionEntries: [
        {
          id: 'squad',
          name: 'Squad',
          type: 'unit',
          selectionEntries: [
            {
              id: 'models',
              name: 'Troopers',
              type: 'model',
              selectionEntries: [
                {
                  id: 'rifle-entry',
                  name: 'Bolt rifle',
                  type: 'upgrade',
                  profiles: [{ id: 'rifle', name: 'Bolt rifle', typeName: 'Ranged Weapons', characteristics: [{ name: 'A', $text: '2' }] }],
                },
              ],
            },
          ],
        },
      ],
    })
    const context = {
      selections: [{ id: 'squad', selections: [{ id: 'models', count: 4, selections: [{ id: 'rifle-entry', count: 1 }] }] }],
      unitSelectionIndex: 0,
    }

    expect(datasheetIn(book, 'cat', 'squad', context)?.profiles).toMatchObject([{ name: 'Bolt rifle', count: 4 }])
  })

  /**
   * A character attached to a bodyguard unit is one unit with it, so a relic that
   * speaks of "models in the bearer's unit" reaches the models it has joined. What
   * the bearer's own weapons do stays with the bearer, and the data draws the
   * difference itself: the whole-unit modifier says `group` and the other does not.
   */
  it('carries a whole-unit enhancement across to the unit a character leads', () => {
    const profiles = (id: string) => [
      { id: `${id}-unit`, name: id, typeName: 'Unit', characteristics: [{ name: 'M', typeId: 'unit-move', $text: '5"' }] },
      {
        id: `${id}-blade`,
        name: 'Blade',
        typeName: 'Melee Weapons',
        characteristics: [{ name: 'A', typeId: 'melee-attacks', $text: '4' }],
      },
    ]
    const book = bookOf({
      selectionEntries: [
        {
          id: 'overlord',
          name: 'Overlord',
          type: 'model',
          profiles: profiles('overlord'),
          selectionEntryGroups: [
            {
              id: 'enhancements',
              name: 'Enhancements',
              selectionEntries: [
                {
                  id: 'ankh',
                  name: 'Destroyer Ankh',
                  type: 'upgrade',
                  modifiers: [
                    { type: 'increment' as const, value: 2, field: 'unit-move', affects: 'self.entries.group.recursive.profiles.Unit' },
                    {
                      type: 'increment' as const,
                      value: 2,
                      field: 'melee-attacks',
                      affects: 'self.entries.recursive.profiles.Melee Weapons',
                    },
                  ],
                },
              ],
            },
          ],
        },
        { id: 'squad', name: 'Squad', type: 'unit', profiles: profiles('squad') },
      ],
    })
    const selections = [{ id: 'overlord', selections: [{ id: 'ankh' }] }, { id: 'squad' }]
    const values = (entryId: string, unitSelectionIndex: number, companions: number[]) =>
      datasheetIn(book, 'cat', entryId, { selections, unitSelectionIndex, companions })?.profiles.map((profile) => ({
        name: profile.name,
        values: profile.values.map((value) => `${value.name} ${value.value}`),
      }))

    // The Move reaches the models the bearer has joined; what the bearer's own blade
    // does is the bearer's alone.
    expect(values('squad', 1, [0])).toEqual([
      { name: 'squad', values: ['M 7"'] },
      { name: 'Blade', values: ['A 4'] },
    ])
    // And without the attachment it stays where it is.
    expect(values('squad', 1, [])).toEqual([
      { name: 'squad', values: ['M 5"'] },
      { name: 'Blade', values: ['A 4'] },
    ])
  })

  /**
   * The real catalogue does not nest an enhancement directly under its bearer: every
   * eligible datasheet links to one shared library of enhancement options, and
   * picking one persists that link as an intermediate selection (`expand` in
   * roster.ts builds exactly this shape). A `parent`-scoped modifier reached through
   * that link previously resolved to the library link itself rather than the
   * bearer, so it matched nothing on the bearer's own profiles and only worked by
   * accident once attached to a unit whose own profiles could never be its lineage.
   */
  it('reaches the bearer through a library of enhancements linked by reference', () => {
    const profiles = (id: string) => [
      {
        id: `${id}-ranged`,
        name: 'Gauss weapon',
        typeName: 'Ranged Weapons',
        characteristics: [{ name: 'Range', typeId: 'range', $text: '18"' }],
      },
    ]
    const book = bookOf({
      sharedSelectionEntryGroups: [
        {
          id: 'enhancements',
          name: 'Enhancements',
          selectionEntries: [
            {
              id: 'gauntlet',
              name: 'Gauntlet of Compression',
              type: 'upgrade',
              modifiers: [
                {
                  type: 'increment' as const,
                  value: 6,
                  field: 'range',
                  scope: 'parent',
                  affects: 'self.entries.group.recursive.profiles.Ranged Weapons',
                },
              ],
            },
          ],
        },
      ],
      selectionEntries: [
        {
          id: 'cryptek',
          name: 'Cryptek',
          type: 'model',
          profiles: profiles('cryptek'),
          entryLinks: [{ id: 'cryptek-enhancements', name: 'Enhancements', targetId: 'enhancements', type: 'selectionEntryGroup' }],
        },
        { id: 'squad', name: 'Squad', type: 'unit', profiles: profiles('squad') },
      ],
    })
    const selections = [{ id: 'cryptek', selections: [{ id: 'cryptek-enhancements', selections: [{ id: 'gauntlet' }] }] }, { id: 'squad' }]
    const values = (entryId: string, unitSelectionIndex: number, companions: number[]) =>
      datasheetIn(book, 'cat', entryId, { selections, unitSelectionIndex, companions })?.profiles.map((profile) => ({
        name: profile.name,
        values: profile.values.map((value) => `${value.name} ${value.value}`),
      }))

    expect(values('cryptek', 0, [])).toEqual([{ name: 'Gauss weapon', values: ['Range 24"'] }])
    expect(values('squad', 1, [0])).toEqual([{ name: 'Gauss weapon', values: ['Range 24"'] }])
  })

  it('keeps every weapon when the loadout asks for the ones not carried', () => {
    const book = bookOf({
      selectionEntries: [
        {
          id: 'captain',
          name: 'Captain',
          type: 'unit',
          selectionEntries: [
            {
              id: 'blade-entry',
              name: 'Blade',
              type: 'upgrade',
              profiles: [{ id: 'blade', name: 'Blade', typeName: 'Melee Weapons', characteristics: [{ name: 'S', $text: '5' }] }],
            },
            {
              id: 'spear-entry',
              name: 'Spear',
              type: 'upgrade',
              profiles: [{ id: 'spear', name: 'Spear', typeName: 'Melee Weapons', characteristics: [{ name: 'S', $text: '6' }] }],
            },
          ],
        },
      ],
    })
    const context = { selections: [{ id: 'captain', selections: [{ id: 'blade-entry', count: 1 }] }], unitSelectionIndex: 0 }
    const views = datasheetViewsIn(book, 'cat', 'captain', context)
    expect(views.selected?.profiles.map((profile) => profile.name)).toEqual(['Blade'])
    expect(views.available?.profiles.map((profile) => profile.name)).toEqual(['Blade', 'Spear'])
    expect(datasheetIn(book, 'cat', 'captain', { ...context, everyWeapon: true })?.profiles.map((profile) => profile.name)).toEqual([
      'Blade',
      'Spear',
    ])
  })

  it('keeps a carried weapon whose profile is linked rather than written on the entry', () => {
    const book = bookOf({
      sharedProfiles: [{ id: 'pistol', name: 'Pistol', typeName: 'Ranged Weapons', characteristics: [{ name: 'S', $text: '4' }] }],
      selectionEntries: [
        {
          id: 'captain',
          name: 'Captain',
          type: 'unit',
          selectionEntries: [
            {
              id: 'blade-entry',
              name: 'Blade',
              type: 'upgrade',
              profiles: [{ id: 'blade', name: 'Blade', typeName: 'Melee Weapons', characteristics: [{ name: 'S', $text: '5' }] }],
            },
            {
              id: 'pistol-entry',
              name: 'Pistol',
              type: 'upgrade',
              infoLinks: [{ id: 'pistol-link', name: 'Pistol', targetId: 'pistol', type: 'profile' }],
            },
          ],
        },
      ],
    })
    const context = {
      selections: [
        {
          id: 'captain',
          selections: [
            { id: 'blade-entry', count: 1 },
            { id: 'pistol-entry', count: 1 },
          ],
        },
      ],
      unitSelectionIndex: 0,
    }
    expect(datasheetViewsIn(book, 'cat', 'captain', context).selected?.profiles.map((profile) => profile.name)).toEqual(['Blade', 'Pistol'])
  })

  describe('a VS pick whose loadout its catalogue tree does not hold', () => {
    type Weapon = { name: string; count: number }
    const weapon = (id: string, name: string, strength = '4', typeName = 'Ranged Weapons'): SelectionEntry => ({
      id: `${id}-entry`,
      name,
      type: 'upgrade',
      profiles: [{ id, name, typeName, characteristics: [{ name: 'S', $text: strength }] }],
    })
    const model = (id: string, name: string, wargear: SelectionEntry[]): SelectionEntry => ({
      id,
      name,
      type: 'model',
      selectionEntries: wargear,
    })
    // The tree stays at `tree`, as it does where the options map files none of the pick's choices; VS Data fields `carriers`.
    const read = (unit: SelectionEntry, tree: Selection['selections'], carriers: { name: string; models: number; weapons: Weapon[] }[]) =>
      weapons(
        datasheetIn(bookOf({ selectionEntries: [unit] }), 'cat', unit.id, {
          selections: [{ id: unit.id, selections: tree }],
          unitSelectionIndex: 0,
          unitSelections: [
            {
              selectionIndex: 0,
              vs: {
                unit: { unit: `vs-${unit.id}`, options: {} },
                size: { min: 1, max: 1, models: 1 },
                carriers,
                models: [],
                wargear: [],
                offTree: true,
              },
            },
          ],
        }),
      )
    const weapons = (sheet: ReturnType<typeof datasheetIn>) =>
      sheet?.profiles.filter((profile) => profile.type.endsWith('Weapons')).map((profile) => [profile.name, profile.count])

    // Tempestus Aquilons: the options map is rejected, so the tree keeps the Tempestor's default sentry flamer.
    const aquilons = (extra: SelectionEntry[] = []): SelectionEntry => ({
      id: 'aquilons',
      name: 'Tempestus Aquilons',
      type: 'unit',
      selectionEntries: [
        model('tempestor', 'Tempestor', [
          weapon('flamer', 'Sentry flamer'),
          weapon('volley', 'Volley gun', '5'),
          { id: 'vox-entry', name: 'Vox-caster', type: 'upgrade' },
          ...extra,
        ]),
      ],
    })
    const flamer = [{ id: 'tempestor', count: 1, selections: [{ id: 'flamer-entry', count: 1 }] }]

    it('shows the weapons VS Data fields, beside wargear that is no weapon', () => {
      const tempestor = {
        name: 'Tempestor',
        models: 1,
        weapons: [
          { name: 'Volley gun', count: 1 },
          { name: 'Vox-caster', count: 1 },
        ],
      }
      expect(read(aquilons(), flamer, [tempestor])).toEqual([['Volley gun', 1]])
    })

    it("keeps the tree's weapons where a VS weapon is none the datasheet holds", () => {
      const tempestor = { name: 'Tempestor', models: 1, weapons: [{ name: 'Hot-shot lascarbine', count: 1 }] }
      expect(read(aquilons(), flamer, [tempestor])).toEqual([['Sentry flamer', 1]])
    })

    it('keeps alike modes of two weapons apart, each counted by its own carriers', () => {
      const plasma = (id: string, name: string, overcharge: string): SelectionEntry => ({
        id: `${id}-entry`,
        name,
        type: 'upgrade',
        profiles: [
          { id: `${id}-standard`, name: 'Plasma - standard', typeName: 'Ranged Weapons', characteristics: [{ name: 'S', $text: '7' }] },
          {
            id: `${id}-overcharge`,
            name: 'Plasma - overcharge',
            typeName: 'Ranged Weapons',
            characteristics: [{ name: 'S', $text: overcharge }],
          },
        ],
      })
      const tank: SelectionEntry = {
        id: 'tank',
        name: 'Tank',
        type: 'unit',
        selectionEntries: [model('tank-model', 'Tank', [plasma('hull', 'Hull plasma', '8'), plasma('turret', 'Turret plasma', '9')])],
      }
      const carrier = {
        name: 'Tank',
        models: 1,
        weapons: [
          { name: 'Hull plasma', count: 1 },
          { name: 'Turret plasma', count: 2 },
        ],
      }
      expect(read(tank, [{ id: 'tank-model', count: 1 }], [carrier])).toEqual([
        ['Plasma - standard', 1],
        ['Plasma - overcharge', 1],
        ['Plasma - standard', 2],
        ['Plasma - overcharge', 2],
      ])
    })

    it("keeps the tree's weapons where the datasheet hides the piece a VS weapon is", () => {
      const lance = weapon('lance', 'Hot-shot lance')
      const hidden = { ...lance, profiles: lance.profiles!.map((profile) => ({ ...profile, hidden: true })) }
      const tempestor = { name: 'Tempestor', models: 1, weapons: [{ name: 'Hot-shot lance', count: 1 }] }
      expect(read(aquilons([hidden]), flamer, [tempestor])).toEqual([['Sentry flamer', 1]])
    })

    it("keeps the tree's weapons where a VS weapon's name is pieces that print otherwise, none of its model", () => {
      const unit: SelectionEntry = {
        id: 'squad',
        name: 'Squad',
        type: 'unit',
        selectionEntries: [
          model('sergeant', 'Sergeant', [weapon('blade', 'Blade', '4'), weapon('sergeant-sword', 'Power sword', '5', 'Melee Weapons')]),
          model('trooper', 'Trooper', [weapon('trooper-sword', 'Power sword', '4', 'Melee Weapons')]),
        ],
      }
      const tree = [{ id: 'sergeant', count: 1, selections: [{ id: 'blade-entry', count: 1 }] }]
      const veteran = { name: 'Veteran', models: 1, weapons: [{ name: 'Power sword', count: 1 }] }
      expect(read(unit, tree, [veteran])).toEqual([['Blade', 1]])
    })

    describe('as a list reads a VS pick taking a choice no options map files', () => {
      const bounded = (min: number, max: number) => [
        { id: 'min', type: 'min' as const, value: min, field: 'selections', scope: 'parent' },
        { id: 'max', type: 'max' as const, value: max, field: 'selections', scope: 'parent' },
      ]
      const record = (name: string, data: Record<string, unknown>) => ({ name, data: { formatVersion: 2, ...data } })
      /** One rules version's VS Data for the catalogue's units `units`, by their VS Data IDs. */
      const release = (
        update: string,
        units: Record<string, string>,
        definitions: Record<string, unknown>,
        ids: { detachments?: Record<string, string>; enhancements?: Record<string, string> } = {},
      ) =>
        vsRosterData(
          {
            release: 'test',
            rulesVersion: { edition: '11th', update },
            unavailable: [],
            points: [],
            definitions: { faction: { host: record('Host', {}) }, ...definitions },
          },
          { books: { cat: 'host' }, detachments: ids.detachments ?? {}, units, enhancements: ids.enhancements ?? {} },
          null,
          (id) => (id in units ? id : undefined),
        )
      /** The pick's weapons on its datasheet panel, read as the list builds it (`rosterDatasheetContext`). */
      const listed = (loaded: LoadedCatalogue, pick: RosterPick, detachmentIds: string[] = []) => {
        const data = { catalogueId: 'cat', entryId: pick.entryId, detachmentIds, picks: [pick], pickIndex: 0 }
        return weapons(rosterDatasheet(loaded, data, rosterDatasheetContext(loaded, data), false, null))
      }

      // Reavers: the Arena Champion's splinter rifle and a Reaver's are two profiles the datasheet prints alike.
      it('counts a weapon every model carries once for each, where each model has its own profile of it', () => {
        const reavers = release(
          'now',
          { reavers: 'host.reavers' },
          {
            unit: { 'host.reavers': record('Reavers', { faction: 'host', keywords: ['MOUNTED'], sizes: [3] }) },
            model: {
              'host.reavers.champion': record('Arena Champion', {
                unit: 'host.reavers',
                min: 1,
                max: 1,
                wargear: { 'host.reavers.rifle': 1 },
              }),
              'host.reavers.reaver': record('Reaver', { unit: 'host.reavers', min: 2, max: 2, wargear: { 'host.reavers.lance': 1 } }),
            },
            'roster-option': {
              'host.reavers.rifles': record('Rifles', {
                unit: 'host.reavers',
                carrier: 'host.reavers.reaver',
                choose: { min: 0, max: 2 },
                replaces: { 'host.reavers.lance': 1 },
                choices: ['host.reavers.rifle'],
              }),
            },
            wargear: { 'host.reavers.rifle': record('Splinter rifle', {}), 'host.reavers.lance': record('Heat lance', {}) },
          },
        )
        const book = bookOf({
          selectionEntries: [
            {
              id: 'reavers',
              name: 'Reavers',
              type: 'unit',
              selectionEntries: [
                model('champion', 'Arena Champion', [weapon('champion-rifle', 'Splinter rifle')]),
                model('reaver', 'Reaver', [weapon('reaver-rifle', 'Splinter rifle'), weapon('lance', 'Heat lance', '14')]),
              ],
            },
          ],
        })
        const rifles = {
          models: { 'host.reavers.champion': 1, 'host.reavers.reaver': 2 },
          options: { 'host.reavers.rifles': { 'host.reavers.rifle': 2 } },
        }
        expect(listed({ ...book, vsRoster: reavers }, { entryId: 'reavers', vs: rifles })).toEqual([['Splinter rifle', 3]])
      })

      // A Pathfinder Team's Recon Drone, whose burst cannon BSData lists as its own entry.
      const pathfinders = (drone: 'cannon' | 'drone' | 'both' | 'none') => {
        const vsRoster = release(
          'now',
          { pathfinders: 'host.pathfinders' },
          {
            unit: { 'host.pathfinders': record('Pathfinder Team', { faction: 'host', keywords: ['INFANTRY'], sizes: [1] }) },
            model: {
              'host.pathfinders.shas-ui': record('Shas’ui', {
                unit: 'host.pathfinders',
                min: 1,
                max: 1,
                wargear: { 'host.pathfinders.carbine': 1 },
              }),
            },
            'roster-option': {
              'host.pathfinders.drones': record('Drones', {
                unit: 'host.pathfinders',
                choose: { min: 0, max: 1 },
                choices: ['host.pathfinders.recon-drone'],
              }),
            },
            wargear: { 'host.pathfinders.carbine': record('Pulse carbine', {}), 'host.pathfinders.recon-drone': record('Recon Drone', {}) },
          },
        )
        const book = bookOf({
          selectionEntries: [
            {
              id: 'pathfinders',
              name: 'Pathfinder Team',
              type: 'unit',
              selectionEntries: [
                { ...model('shas-ui', 'Shas’ui', [weapon('carbine', 'Pulse carbine')]), constraints: bounded(1, 1) },
                drone === 'drone' || drone === 'both'
                  ? weapon('drone', 'Recon Drone', '5')
                  : { id: 'drone-entry', name: 'Recon Drone', type: 'upgrade' },
                ...(drone === 'cannon' || drone === 'both' ? [weapon('drone-cannon', 'Drone burst cannon', '8')] : []),
              ],
            },
          ],
        })
        const pick = {
          models: { 'host.pathfinders.shas-ui': 1 },
          options: { 'host.pathfinders.drones': { 'host.pathfinders.recon-drone': 1 } },
        }
        return listed({ ...book, vsRoster }, { entryId: 'pathfinders', vs: pick })
      }

      it('shows the weapon VS Data files under a drone, which the datasheet lists apart', () => {
        expect(pathfinders('cannon')).toEqual([
          ['Pulse carbine', 1],
          ['Drone burst cannon', 1],
        ])
      })

      it("keeps the tree's weapons where the datasheet holds a drone without the weapon VS Data files under it", () => {
        // The tree holds no weapon, since no options map arms it; VS Data's carriers would print the pulse carbine alone.
        expect(pathfinders('none')).toEqual([])
      })

      it('places a drone the datasheet prints as a weapon of its own name, before a burst cannon another model has', () => {
        for (const drone of ['drone', 'both'] as const)
          expect(pathfinders(drone)).toEqual([
            ['Pulse carbine', 1],
            ['Recon Drone', 1],
          ])
      })

      // Tempestus Aquilons: the Tempestor swaps its sentry flamer for a volley gun, but its lascarbine is none the datasheet
      // holds, so the whole sheet reads as the tree's rather than as the volley gun alone.
      it("keeps the whole tree's sheet, not only the weapons it places, where one VS weapon is none the datasheet holds", () => {
        const vsRoster = release(
          'now',
          { aquilons: 'host.aquilons' },
          {
            unit: { 'host.aquilons': record('Tempestus Aquilons', { faction: 'host', keywords: ['INFANTRY'], sizes: [1] }) },
            model: {
              'host.aquilons.tempestor': record('Tempestor', {
                unit: 'host.aquilons',
                min: 1,
                max: 1,
                wargear: { 'host.aquilons.carbine': 1, 'host.aquilons.flamer': 1 },
              }),
            },
            'roster-option': {
              'host.aquilons.sentry': record('Sentry', {
                unit: 'host.aquilons',
                carrier: 'host.aquilons.tempestor',
                choose: { min: 0, max: 1 },
                replaces: { 'host.aquilons.flamer': 1 },
                choices: ['host.aquilons.volley'],
              }),
            },
            wargear: {
              'host.aquilons.carbine': record('Hot-shot lascarbine', {}),
              'host.aquilons.flamer': record('Sentry flamer', {}),
              'host.aquilons.volley': record('Volley gun', {}),
            },
          },
        )
        const book = bookOf({
          selectionEntries: [
            {
              id: 'aquilons',
              name: 'Tempestus Aquilons',
              type: 'unit',
              selectionEntries: [
                {
                  ...model('tempestor', 'Tempestor', [
                    { ...weapon('flamer', 'Sentry flamer'), constraints: bounded(1, 1) },
                    weapon('volley', 'Volley gun', '5'),
                  ]),
                  constraints: bounded(1, 1),
                },
              ],
            },
          ],
        })
        const pick = { models: { 'host.aquilons.tempestor': 1 }, options: { 'host.aquilons.sentry': { 'host.aquilons.volley': 1 } } }
        expect(listed({ ...book, vsRoster }, { entryId: 'aquilons', vs: pick })).toEqual([['Sentry flamer', 1]])
      })

      // The current release no longer fields the Veteran, so the pick is read in the earlier one, whose map alone files the
      // Detachment's Enhancement under the catalogue's relic.
      it('arms a pick read in an earlier rules version with the weapon its Enhancement gives there', () => {
        const squad = (veteran: string) => ({
          unit: { 'host.squad': record('Squad', { faction: 'host', keywords: ['INFANTRY', 'CHARACTER'], sizes: [1] }) },
          model: {
            [`host.squad.${veteran}`]: record('Veteran', { unit: 'host.squad', min: 1, max: 1, wargear: { 'host.squad.rifle': 1 } }),
          },
          detachment: { 'host.det': record('Det', { faction: 'host' }) },
          enhancement: { 'host.det.relic': record('Relic', { detachment: 'host.det', eligibility: { anyOf: [{}] } }) },
          'roster-option': {
            'host.squad.special': record('Special', {
              unit: 'host.squad',
              carrier: `host.squad.${veteran}`,
              choose: { min: 0, max: 1 },
              replaces: { 'host.squad.rifle': 1 },
              choices: ['host.squad.lance'],
            }),
          },
          wargear: { 'host.squad.rifle': record('Rifle', {}), 'host.squad.lance': record('Lance', {}) },
        })
        const detachments = { det: 'host.det' }
        const earlier = release('earlier', { squad: 'host.squad' }, squad('veteran'), {
          detachments,
          enhancements: { 'host.det/relic-entry': 'host.det.relic' },
        })
        const loaded = {
          ...bookOf({
            selectionEntries: [
              {
                id: 'detachment',
                name: 'Detachment',
                type: 'upgrade',
                selectionEntryGroups: [
                  { id: 'detachments', name: 'Detachment', selectionEntries: [{ id: 'det', name: 'Det', type: 'upgrade' }] },
                ],
              },
              {
                id: 'squad',
                name: 'Squad',
                type: 'unit',
                selectionEntries: [
                  { ...model('veteran', 'Veteran', [weapon('rifle', 'Rifle'), weapon('lance', 'Lance', '9')]), constraints: bounded(1, 1) },
                ],
                selectionEntryGroups: [
                  {
                    id: 'enhancements',
                    name: 'Enhancements',
                    constraints: bounded(0, 1),
                    selectionEntries: [weapon('relic', 'Relic blade', '6', 'Melee Weapons')],
                  },
                ],
              },
            ],
          }),
          vsRoster: release('now', { squad: 'host.squad' }, squad('trooper'), { detachments }),
          vsRosterIn: (version: string) => (version === 'earlier' ? earlier : null),
        }
        const pick = {
          models: { 'host.squad.veteran': 1 },
          options: { 'host.squad.special': { 'host.squad.lance': 1 } },
          enhancement: 'host.det.relic',
        }
        expect(listed(loaded, { entryId: 'squad', rulesVersion: 'earlier', vs: pick }, ['det'])).toEqual([
          ['Lance', 1],
          ['Relic blade', 1],
        ])
      })
    })
  })

  /**
   * An enhancement belongs to the unit that bears it. Every datasheet that may take
   * one carries the same condition, naming the same shared entry, and a datasheet
   * sits directly in the force — so reading the force there had each of them ask
   * whether the *army* held the relic, and one character's ankh sharpened another
   * character's blade.
   */
  it('keeps an enhancement on the unit that bears it', () => {
    const sheet = (id: string, name: string) => ({
      id,
      name,
      type: 'model' as const,
      selectionEntries: [
        {
          id: `${id}-blade`,
          name: 'Blade',
          type: 'upgrade' as const,
          profiles: [
            {
              id: `${id}-blade-profile`,
              name: 'Blade',
              typeName: 'Melee Weapons',
              characteristics: [{ name: 'S', typeId: 'melee-strength', $text: '8' }],
            },
          ],
        },
      ],
      entryLinks: [{ id: `${id}-ankh`, name: 'Destroyer Ankh', targetId: 'ankh', type: 'selectionEntry' as const }],
      modifierGroups: [
        {
          conditions: [
            { type: 'atLeast' as const, value: 1, field: 'selections', scope: 'parent', childId: 'ankh', includeChildSelections: true },
          ],
          modifiers: [
            { type: 'increment' as const, value: 2, field: 'melee-strength', affects: 'self.entries.recursive.profiles.Melee Weapons' },
          ],
        },
      ],
    })
    const book = bookOf({
      selectionEntries: [sheet('overlord', 'Overlord'), sheet('lord', 'Lord')],
      sharedSelectionEntries: [{ id: 'ankh', name: 'Destroyer Ankh', type: 'upgrade' }],
    })
    const selections = [
      { id: 'overlord', selections: [{ id: 'overlord-blade' }, { id: 'overlord-ankh' }] },
      { id: 'lord', selections: [{ id: 'lord-blade' }] },
    ]

    const bearer = datasheetIn(book, 'cat', 'overlord', { selections, unitSelectionIndex: 0 })
    expect(bearer?.profiles[0]?.values[0]).toEqual({ name: 'S', value: '10', baseValue: '8', modifiers: ['Destroyer Ankh'] })
    const other = datasheetIn(book, 'cat', 'lord', { selections, unitSelectionIndex: 1 })
    expect(other?.profiles[0]?.values[0]).toEqual({ name: 'S', value: '8' })
  })
})

describe('the wounds one model of a datasheet takes', () => {
  const profile = (type: string, ...wounds: string[]) => ({
    type,
    values: wounds.map((value) => ({ name: 'W', value })),
  })

  it('is read off the unit profile', () => {
    expect(woundsOf([profile('Unit', '12')])).toBe(12)
  })

  it('is read whatever case the book writes the profile type in', () => {
    expect(woundsOf([{ type: 'unit', values: [{ name: 'Wounds', value: '4' }] }])).toBe(4)
  })

  it('is read whatever the book pads the characteristic name with', () => {
    expect(woundsOf([{ type: 'Unit', values: [{ name: ' W ', value: '3' }] }])).toBe(3)
  })

  it('leaves out a profile that gives its model no wounds', () => {
    expect(woundsOf([profile('Unit', '3'), profile('Unit', '0'), profile('Unit', '-')])).toBe(3)
  })

  it('is the shared number when several kinds of model agree on it', () => {
    expect(woundsOf([profile('Unit', '3'), profile('Unit', '3')])).toBe(3)
  })

  it('is unknown when the kinds of model disagree', () => {
    // A sergeant standing with his veterans. A unit is one row here, so naming either
    // number would be wrong for the rest of the squad.
    expect(woundsOf([profile('Unit', '4'), profile('Unit', '3')])).toBeNull()
  })

  it('is unknown when nothing states it', () => {
    expect(woundsOf([{ type: 'Unit', values: [{ name: 'T', value: '5' }] }])).toBeNull()
  })

  it('ignores a weapon profile that happens to carry the same letter', () => {
    expect(woundsOf([profile('Ranged Weapons', '2'), profile('Unit', '6')])).toBe(6)
  })
})

describe('the datasheet record', () => {
  const book = bookOf({
    sharedRules: [{ id: 'deep-strike', name: 'Deep Strike', description: 'Arrive from reserves.' }],
    selectionEntries: [
      {
        id: 'squad',
        name: 'Squad',
        type: 'unit',
        profiles: [
          { id: 'squad-profile', name: 'Squad', typeName: 'Unit' },
          ability('own', 'Own Ability'),
          {
            id: 'rifle',
            name: 'Bolt rifle',
            typeName: 'Ranged Weapons',
            characteristics: [{ name: 'Keywords', typeId: 'keywords', $text: 'Assault, Heavy' }],
          },
        ],
        infoLinks: [{ id: 'deep-link', targetId: 'deep-strike', type: 'rule', name: 'Deep Strike' }],
        infoGroups: [{ id: 'notes', name: 'Notes', profiles: [ability('prose', 'Long Prose')] }],
      },
    ],
  })

  it('is assembled once per snapshot', () => {
    expect(datasheetIn(book, 'cat', 'squad')).toBe(datasheetIn(book, 'cat', 'squad'))
  })

  it('indexes abilities and weapons for search, leaving rules prose out', () => {
    expect(datasheetSearchFieldsIn(book, 'cat', 'squad')).toMatchObject({
      abilities: ['Own Ability', 'Deep Strike'],
      weapons: ['Bolt rifle'],
      weaponKeywords: ['Assault', 'Heavy'],
    })
  })

  it('names every ability, prose included, for the rules pricing reads', () => {
    expect(abilityNamesIn(book, 'cat', 'squad')).toEqual(expect.arrayContaining(['Own Ability', 'Deep Strike', 'Long Prose']))
  })
})
