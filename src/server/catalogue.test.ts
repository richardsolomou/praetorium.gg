import { describe, expect, it } from 'vitest'
import {
  abilityNamesIn,
  datasheetIn,
  datasheetSearchFieldsIn,
  datasheetViewsIn,
  unitBattleDetailsIn,
  vsTreeFollows,
  woundsOf,
} from '../shared/catalogue'
import type { SelectionEntry } from '../core/catalogue'
import { ability, bookOf, card, categories, shelfOf, withCards } from './catalogue.fixtures'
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

  describe("whether a VS pick's tree holds what the pick takes", () => {
    // The tree's sentry weapon is one of a group, which the options map files the VS choice under.
    const book = bookOf({
      selectionEntries: [
        {
          id: 'captain',
          name: 'Captain',
          type: 'unit',
          selectionEntryGroups: [
            {
              id: 'sentry',
              name: 'Sentry weapon',
              selectionEntries: [
                { id: 'flamer-entry', name: 'Flamer', type: 'upgrade' },
                { id: 'volley-entry', name: 'Volley gun', type: 'upgrade' },
              ],
            },
          ],
        },
      ],
    })
    const mapped = {
      ...book,
      vsRoster: {
        shell: { captain: { 'vs-sentry': { 'vs-volley-gun': [['sentry', 'volley-entry']] } } },
      } as unknown as LoadedCatalogue['vsRoster'],
    }
    const pick = (options: Record<string, Record<string, number>>, rulesVersion?: string) => ({
      unit: { unit: 'vs-captain', options },
      ...(rulesVersion ? { rulesVersion } : {}),
    })

    it('holds a pick that takes no option, as one saved at zero takes none', () => {
      expect(vsTreeFollows(book, 'captain', pick({}))).toBe(true)
      expect(vsTreeFollows(book, 'captain', pick({ 'vs-sentry': { 'vs-volley-gun': 0 } }))).toBe(true)
    })

    it('holds a choice the options map places, and not one it has no place for', () => {
      expect(vsTreeFollows(mapped, 'captain', pick({ 'vs-sentry': { 'vs-volley-gun': 1 } }))).toBe(true)
      expect(vsTreeFollows(book, 'captain', pick({ 'vs-sentry': { 'vs-volley-gun': 1 } }))).toBe(false)
    })

    it('never holds the choices of a pick read in an earlier rules version, whose tree that release built', () => {
      expect(vsTreeFollows(mapped, 'captain', pick({ 'vs-sentry': { 'vs-volley-gun': 1 } }, 'earlier'))).toBe(false)
    })
  })

  describe('a VS pick whose options map the tree rejects', () => {
    // The tree keeps its default flamer, as a rejected options map leaves it; VS Data fields what the player took.
    const captain = (extra: SelectionEntry[] = []): SelectionEntry => ({
      id: 'captain',
      name: 'Captain',
      type: 'unit',
      selectionEntries: [
        {
          id: 'flamer-entry',
          name: 'Flamer',
          type: 'upgrade',
          profiles: [{ id: 'flamer', name: 'Flamer', typeName: 'Ranged Weapons', characteristics: [{ name: 'S', $text: '4' }] }],
        },
        {
          id: 'volley-entry',
          name: 'Volley gun',
          type: 'upgrade',
          profiles: [{ id: 'volley', name: 'Volley gun', typeName: 'Ranged Weapons', characteristics: [{ name: 'S', $text: '5' }] }],
        },
        ...extra,
      ],
    })
    const fielding = (weapons: { name: string; count: number; wargear?: string[] }[]) => ({
      selections: [{ id: 'captain', selections: [{ id: 'flamer-entry', count: 1 }] }],
      unitSelectionIndex: 0,
      unitSelections: [
        {
          selectionIndex: 0,
          vs: {
            // The player swapped the sentry weapon, a choice the tree follows only where the options map places it.
            unit: { unit: 'vs-captain', options: { 'captain-sentry': { 'volley-gun': 1 } } },
            size: { min: 1, max: 1, models: 1 },
            carriers: [{ name: 'Captain', models: 1, weapons }],
            models: [],
            wargear: [],
          },
        },
      ],
    })
    const shown = (views: ReturnType<typeof datasheetViewsIn>) => views.selected?.profiles.map((profile) => [profile.name, profile.count])

    it('shows the weapons VS Data fields, not the default loadout', () => {
      const book = bookOf({ selectionEntries: [captain()] })
      expect(shown(datasheetViewsIn(book, 'cat', 'captain', fielding([{ name: 'Volley gun', count: 1 }])))).toEqual([['Volley gun', 1]])
    })

    it("keeps the tree's weapons where a VS weapon names no profile the datasheet prints", () => {
      const book = bookOf({ selectionEntries: [captain()] })
      const views = datasheetViewsIn(book, 'cat', 'captain', fielding([{ name: 'Heavy bolt pistol', count: 1 }]))
      expect(views.selected?.profiles.map((profile) => profile.name)).toEqual(['Flamer'])
    })

    it('shows the VS weapons beside wargear that is no weapon, as a vox-caster', () => {
      const book = {
        ...bookOf({ selectionEntries: [captain()] }),
        vsProfiles: {
          units: {},
          lines: {
            'vs-captain': {
              models: [],
              unit: [],
              weapons: [{ keys: ['volley gun'], melee: false, values: {}, id: 'vs-volley', name: 'Volley gun', wargear: 'vs-volley-gun' }],
            },
          },
        },
      }
      const views = datasheetViewsIn(
        book,
        'cat',
        'captain',
        fielding([
          { name: 'Volley gun', count: 1, wargear: ['vs-volley-gun'] },
          { name: 'Vox-caster', count: 1, wargear: ['vs-vox-caster'] },
        ]),
      )
      expect(shown(views)).toEqual([['Volley gun', 1]])
    })

    it("keeps the tree's weapons for an unmapped piece where a VS weapon line names no wargear", () => {
      const line = { melee: false, values: {}, id: 'vs-volley', name: 'Volley gun' }
      const book = {
        ...bookOf({ selectionEntries: [captain()] }),
        vsProfiles: {
          units: {},
          lines: {
            'vs-captain': {
              models: [],
              unit: [],
              weapons: [
                { ...line, keys: ['volley gun'], wargear: 'vs-volley-gun' },
                { ...line, id: 'vs-lance', name: 'Lance', keys: ['lance'] },
              ],
            },
          },
        },
      }
      const views = datasheetViewsIn(
        book,
        'cat',
        'captain',
        fielding([
          { name: 'Volley gun', count: 1, wargear: ['vs-volley-gun'] },
          { name: 'Lance', count: 1, wargear: ['vs-lance'] },
        ]),
      )
      expect(views.selected?.profiles.map((profile) => profile.name)).toEqual(['Flamer'])
    })

    const blade = (id: string, attacks: string): SelectionEntry => ({
      id: `${id}-entry`,
      name: 'Blade',
      type: 'upgrade',
      profiles: [{ id, name: 'Blade', typeName: 'Melee Weapons', characteristics: [{ name: 'A', $text: attacks }] }],
    })
    const characteristics = (views: ReturnType<typeof datasheetViewsIn>) =>
      views.selected?.profiles.map((profile) => [profile.name, profile.values.map((value) => `${value.name} ${value.value}`)])

    it("keeps the tree's weapons where the pick is read in an earlier rules version than VS Data's weapon lines", () => {
      const book = {
        ...bookOf({ selectionEntries: [captain()] }),
        vsProfiles: {
          units: {},
          lines: {
            'vs-captain': {
              models: [],
              unit: [],
              weapons: [{ keys: ['volley gun'], melee: false, values: {}, id: 'vs-volley', name: 'Volley gun', wargear: 'vs-volley-gun' }],
            },
          },
        },
      }
      const context = fielding([
        { name: 'Volley gun', count: 1, wargear: ['vs-volley-gun'] },
        { name: 'Gun stock', count: 1, wargear: ['earlier-gun-stock'] },
      ])
      // An earlier release's wargear IDs aren't in the current lines, so nothing says the Gun stock is no weapon.
      Object.assign(context.unitSelections[0]!.vs, { rulesVersion: 'earlier' })
      expect(datasheetViewsIn(book, 'cat', 'captain', context).selected?.profiles.map((profile) => profile.name)).toEqual(['Flamer'])
    })

    it("keeps the tree's weapons where a VS weapon's name reaches profiles of two entries", () => {
      // Each kind of model prints its own Blade, as a Terminator Sergeant's Power weapon and his squad's; the tree's
      // Captain carries none, so even a model it names alike reads its Blade by name, and reaches both.
      const book = bookOf({ selectionEntries: [captain([blade('captain-blade', '2'), blade('trooper-blade', '3')])] })
      const views = datasheetViewsIn(
        book,
        'cat',
        'captain',
        fielding([
          { name: 'Volley gun', count: 1 },
          { name: 'Blade', count: 1 },
        ]),
      )
      expect(characteristics(views)).toEqual([['Flamer', ['S 4']]])
    })

    it('shows every mode of a VS weapon its model reads by name', () => {
      const mode = (id: string, name: string, strength: string) => ({
        id,
        name,
        typeName: 'Ranged Weapons',
        characteristics: [{ name: 'S', $text: strength }],
      })
      const blastgun: SelectionEntry = {
        id: 'blastgun-entry',
        name: 'Blastgun',
        type: 'upgrade',
        profiles: [mode('blastgun-standard', '➤ Blastgun - standard', '8'), mode('blastgun-supercharge', '➤ Blastgun - supercharge', '9')],
      }
      const book = bookOf({ selectionEntries: [captain([blastgun])] })
      const context = fielding([{ name: 'Blastgun', count: 1 }])
      // VS Data names its model otherwise than the tree's carrier, so its Blastgun is read by name: both its modes.
      context.unitSelections[0]!.vs.carriers[0]!.name = 'Warhound'
      expect(characteristics(datasheetViewsIn(book, 'cat', 'captain', context))).toEqual([
        ['➤ Blastgun - standard', ['S 8']],
        ['➤ Blastgun - supercharge', ['S 9']],
      ])
    })

    const reavers = (championExtra: { name: string; $text: string }[] = []) => {
      const rifle = (model: string, extra: { name: string; $text: string }[] = []): SelectionEntry => ({
        id: `${model}-rifle`,
        name: 'Splinter rifle',
        type: 'upgrade',
        profiles: [
          {
            id: `${model}-rifle-profile`,
            name: 'Splinter rifle',
            typeName: 'Ranged Weapons',
            characteristics: [{ name: 'S', $text: '2' }, ...extra],
          },
        ],
      })
      const lance: SelectionEntry = {
        id: 'lance',
        name: 'Heat lance',
        type: 'upgrade',
        profiles: [{ id: 'lance-profile', name: 'Heat lance', typeName: 'Ranged Weapons', characteristics: [{ name: 'S', $text: '7' }] }],
      }
      const book = bookOf({
        selectionEntries: [
          {
            id: 'reavers',
            name: 'Reavers',
            type: 'unit',
            selectionEntries: [
              { id: 'champion', name: 'Champion', type: 'model', selectionEntries: [rifle('champion', championExtra)] },
              { id: 'reaver', name: 'Reaver', type: 'model', selectionEntries: [rifle('reaver'), lance] },
            ],
          },
        ],
      })
      // One Reaver swaps to a Heat lance; the Champion and the other Reaver each keep a Splinter rifle, which the sheet
      // prints once for each model, alike. Counted apart, one row of each would read one and merge into one.
      return datasheetViewsIn(book, 'cat', 'reavers', {
        selections: [
          {
            id: 'reavers',
            selections: [
              { id: 'champion', count: 1, selections: [{ id: 'champion-rifle', count: 1 }] },
              { id: 'reaver', count: 2, selections: [{ id: 'reaver-rifle', count: 1 }] },
            ],
          },
        ],
        unitSelectionIndex: 0,
        unitSelections: [
          {
            selectionIndex: 0,
            vs: {
              unit: { unit: 'vs-reavers', options: { 'reaver-weapon': { 'heat-lance': 1 } } },
              size: { min: 3, max: 3, models: 3 },
              carriers: [
                { name: 'Champion', models: 1, weapons: [{ name: 'Splinter rifle', count: 1 }] },
                {
                  name: 'Reaver',
                  models: 2,
                  weapons: [
                    { name: 'Splinter rifle', count: 1 },
                    { name: 'Heat lance', count: 1 },
                  ],
                },
              ],
              models: [],
              wargear: [],
            },
          },
        ],
      })
    }

    it("keeps the tree's weapons where two models carry one weapon the sheet prints alike for each", () => {
      expect(shown(reavers())).toEqual([
        ['Splinter rifle', 1],
        ['Splinter rifle', 2],
      ])
    })

    it("keeps the tree's weapons where the alike profiles differ only by an empty characteristic the sheet drops", () => {
      expect(shown(reavers([{ name: 'Keywords', $text: '' }]))).toEqual([
        ['Splinter rifle', 1],
        ['Splinter rifle', 2],
      ])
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
