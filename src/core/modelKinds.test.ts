import { describe, expect, it } from 'vitest'
import { buildIndex, type Catalogue, type CatalogueFile, type Constraint, type SelectionEntry } from './catalogue'
import { heldWargear } from '../shared/heldWargear'
import { choiceOptionWargear, modelKindsOf, optionWargear } from './modelKinds'
import { buildUnit } from './roster'
import { allAt } from './selection'
import { wargearOf } from './wargear'

const PTS = 'cost-pts'
const system: CatalogueFile = { gameSystem: { id: 'gs', name: 'Test', costTypes: [{ id: PTS, name: 'pts' }] } }

const indexOf = (catalogue: Partial<Catalogue>) =>
  buildIndex([system, { catalogue: { id: 'cat', name: 'Test catalogue', ...catalogue } }], 'test-revision')

const mandatory = (id: string) => [{ id, type: 'min' as const, value: 1, field: 'selections', scope: 'parent' }]

it('identifies separately customizable weapons even when their parent loadout is unselected', () => {
  const index = indexOf({
    sharedSelectionEntries: [
      {
        id: 'squad',
        name: 'Squad',
        type: 'unit',
        selectionEntries: [
          {
            id: 'banner',
            name: 'Banner',
            type: 'upgrade',
            constraints: [{ id: 'banner-max', type: 'max', value: 1, field: 'selections', scope: 'parent' }],
          },
          {
            id: 'leader',
            name: 'Leader',
            type: 'model',
            constraints: mandatory('leader-min'),
            selectionEntryGroups: [
              {
                id: 'loadout',
                name: 'Loadout',
                defaultSelectionEntryId: 'axe',
                constraints: [
                  ...mandatory('loadout-min'),
                  { id: 'loadout-max', type: 'max', value: 1, field: 'selections', scope: 'parent' },
                ],
                selectionEntries: [
                  { id: 'axe', name: 'Great axe', type: 'upgrade' },
                  {
                    id: 'pair',
                    name: 'Blade and Rifle',
                    type: 'upgrade',
                    selectionEntryGroups: ['Blade', 'Rifle'].map((name) => ({
                      id: `${name}-slot`,
                      name: `${name} slot`,
                      defaultSelectionEntryId: name,
                      constraints: [
                        ...mandatory(`${name}-min`),
                        { id: `${name}-max`, type: 'max', value: 1, field: 'selections', scope: 'parent' },
                      ],
                      selectionEntries: [
                        { id: name, name, type: 'upgrade' },
                        { id: `${name}-replacement`, name: `Other ${name}`, type: 'upgrade' },
                      ],
                    })),
                  },
                ],
              },
            ],
          },
        ],
      },
    ],
  })
  const unit = buildUnit('squad', index)!
  const rows = modelKindsOf('squad', unit.selection, index).flatMap((model) => model.rows)

  expect(rows.find((row) => row.optionId === 'pair')).toMatchObject({ pieces: ['Blade', 'Rifle'], separatePieces: true })
  expect(rows.map((row) => row.name)).toEqual(['Great axe', 'Blade and Rifle'])
})

it('totals wargear across repeated selections of one option', () => {
  const index = indexOf({
    sharedSelectionEntries: [
      {
        id: 'squad',
        name: 'Bike Squad',
        type: 'unit',
        selectionEntryGroups: [
          {
            id: 'models',
            name: 'Models',
            defaultSelectionEntryId: 'bike',
            constraints: [
              { id: 'models-min', type: 'min', value: 3, field: 'selections', scope: 'parent' },
              { id: 'models-max', type: 'max', value: 3, field: 'selections', scope: 'parent' },
            ],
            selectionEntries: [
              {
                id: 'bike',
                name: 'Bike',
                type: 'model',
                selectionEntries: [
                  { id: 'bolt-pistol', name: 'Bolt pistol', type: 'upgrade', constraints: mandatory('pistol-min') },
                  { id: 'twin-bolter', name: 'Twin bolter', type: 'upgrade', collective: true, constraints: mandatory('bolter-min') },
                ],
              },
            ],
          },
        ],
      },
    ],
  })
  const selected = allAt(buildUnit('squad', index)!.selection, ['models', 'bike'])

  expect(optionWargear('bike', index, {}, selected)).toEqual([
    { name: 'Bolt pistol', count: 3 },
    { name: 'Twin bolter', count: 3 },
  ])
})

it('separates a champion whose mandatory weapon can take an additional copy', () => {
  const index = indexOf({
    sharedSelectionEntries: [
      {
        id: 'squad',
        name: 'Terminators',
        type: 'unit',
        selectionEntries: [
          {
            id: 'champion',
            name: 'Terminator Champion',
            type: 'model',
            constraints: mandatory('champion-min'),
            entryLinks: [
              { id: 'champion-blade', targetId: 'blade', type: 'selectionEntry' },
              {
                id: 'champion-gauntlet',
                targetId: 'gauntlet',
                type: 'selectionEntry',
                modifiers: [{ type: 'set', field: 'gauntlet-max', value: 2 }],
              },
              { id: 'champion-icon', targetId: 'icon', type: 'selectionEntry' },
            ],
          },
        ],
        selectionEntryGroups: [
          {
            id: 'terminators',
            name: 'Terminators',
            constraints: [
              { id: 'terminators-min', type: 'min', value: 2, field: 'selections', scope: 'parent' },
              { id: 'terminators-max', type: 'max', value: 5, field: 'selections', scope: 'parent' },
            ],
            selectionEntries: [
              {
                id: 'terminator',
                name: 'Terminator',
                type: 'model',
                constraints: [
                  { id: 'terminator-min', type: 'min', value: 2, field: 'selections', scope: 'parent' },
                  { id: 'terminator-max', type: 'max', value: 5, field: 'selections', scope: 'parent' },
                ],
                entryLinks: [
                  { id: 'terminator-blade', targetId: 'blade', type: 'selectionEntry' },
                  { id: 'terminator-gauntlet', targetId: 'gauntlet', type: 'selectionEntry' },
                ],
              },
            ],
          },
        ],
      },
      {
        id: 'blade',
        name: 'Blade',
        type: 'upgrade',
        constraints: [
          { id: 'blade-min', type: 'min', value: 1, field: 'selections', scope: 'parent' },
          { id: 'blade-max', type: 'max', value: 1, field: 'selections', scope: 'parent' },
        ],
      },
      {
        id: 'gauntlet',
        name: 'Gauntlet',
        type: 'upgrade',
        constraints: [
          { id: 'gauntlet-min', type: 'min', value: 1, field: 'selections', scope: 'parent' },
          { id: 'gauntlet-max', type: 'max', value: 1, field: 'selections', scope: 'parent' },
        ],
      },
      {
        id: 'icon',
        name: 'Icon',
        type: 'upgrade',
        constraints: [{ id: 'icon-max', type: 'max', value: 1, field: 'selections', scope: 'parent' }],
      },
    ],
  })
  const built = buildUnit('squad', index)!

  expect(built.choices).toContainEqual(
    expect.objectContaining({
      key: 'champion/champion-gauntlet',
      owner: expect.objectContaining({ name: 'Terminator Champion' }),
      options: [expect.objectContaining({ id: 'champion-gauntlet', count: 1, min: 1, max: 2 })],
    }),
  )
  expect(modelKindsOf('squad', built.selection, index).map((kind) => kind.name)).toEqual(['Terminator Champion', 'Terminator'])
  const armed = buildUnit('squad', index, undefined, undefined, {
    spreads: { 'champion/champion-gauntlet': { 'champion-gauntlet': 2 } },
  })!
  expect(armed.choices.find((choice) => choice.key === 'champion/champion-gauntlet')?.options[0]?.count).toBe(2)
  expect(wargearOf(armed.selection, index)).toContainEqual({ name: 'Gauntlet', count: 4 })
})

describe('loadouts the catalogue files a weapon at a time', () => {
  const loadout = (id: string, name: string, weapons: readonly string[], profile?: string) => ({
    id,
    name,
    type: 'model' as const,
    ...(profile ? { profiles: [{ id: `${id}-profile`, name: profile, typeName: 'Unit' }] } : {}),
    selectionEntries: weapons.map((weapon, position) => ({
      id: `${id}-${position}`,
      name: weapon,
      type: 'upgrade' as const,
      constraints: mandatory(`${id}-${position}-min`),
    })),
  })

  const squadOf = (groups: { id: string; name: string; models: SelectionEntry[] }[]) =>
    indexOf({
      sharedSelectionEntries: [
        {
          id: 'squad',
          name: 'Warriors',
          type: 'unit',
          selectionEntryGroups: groups.map((group) => ({
            id: group.id,
            name: group.name,
            defaultSelectionEntryId: group.models[0]?.id,
            constraints: [
              { id: `${group.id}-min`, type: 'min' as const, value: 2, field: 'selections', scope: 'parent' },
              { id: `${group.id}-max`, type: 'max' as const, value: 2, field: 'selections', scope: 'parent' },
            ],
            selectionEntries: group.models,
          })),
        },
      ],
    })

  const kindsOf = (index: ReturnType<typeof indexOf>) => modelKindsOf('squad', buildUnit('squad', index)!.selection, index)

  it('gathers loadouts that differ by one weapon into the model they are all of', () => {
    const index = squadOf([
      {
        id: 'models',
        name: '10-20 Warriors',
        models: [
          loadout('flayer', 'Warrior w/ gauss flayer', ['Gauss flayer', 'Close combat weapon']),
          loadout('reaper', 'Warrior w/ gauss reaper', ['Gauss reaper', 'Close combat weapon']),
        ],
      },
    ])
    const kinds = kindsOf(index)

    expect(kinds).toHaveLength(1)
    expect(kinds[0]?.name).toBe('Warrior')
    expect(kinds[0]?.fixed).toEqual([{ name: 'Close combat weapon' }])
    expect(kinds[0]?.rows.map((row) => [row.name, row.optionId])).toEqual([
      ['Gauss flayer', 'flayer'],
      ['Gauss reaper', 'reaper'],
    ])
  })

  /** The same model, wherever the catalogue chose to file each of its weapons. */
  it('gathers loadouts of one model across the groups they are split between', () => {
    const index = squadOf([
      {
        id: 'models',
        name: '10-20 Warriors',
        models: [
          loadout('flayer', 'Warrior w/ gauss flayer', ['Gauss flayer', 'Close combat weapon']),
          loadout('reaper', 'Warrior w/ gauss reaper', ['Gauss reaper', 'Close combat weapon']),
        ],
      },
      {
        id: 'heavies',
        name: 'Heavy weapons',
        models: [
          loadout('cannon', 'Warrior w/ heavy cannon', ['Heavy cannon', 'Close combat weapon']),
          loadout('beamer', 'Warrior w/ plasma beamer', ['Plasma beamer', 'Close combat weapon']),
        ],
      },
    ])
    const kinds = kindsOf(index)

    expect(kinds).toHaveLength(1)
    expect(kinds[0]?.rows.map((row) => row.name)).toEqual(['Gauss flayer', 'Gauss reaper', 'Heavy cannon', 'Plasma beamer'])
  })

  it('groups paired loadouts as indivisible rows under their model type', () => {
    const index = squadOf([
      {
        id: 'models',
        name: 'Custodians',
        models: [
          loadout('spear', 'Custodian w/ gauntlet and bolter', ['Solerite gauntlet', 'Lastrum bolter']),
          loadout('axe', 'Custodian w/ talon and firepike', ['Solerite talon', 'Infernus firepike']),
        ],
      },
    ])

    expect(kindsOf(index).map((kind) => ({ name: kind.name, rows: kind.rows }))).toEqual([
      {
        name: 'Custodian',
        rows: [
          {
            name: 'Solerite gauntlet and Lastrum bolter',
            pieces: ['Solerite gauntlet', 'Lastrum bolter'],
            choiceKey: 'models',
            optionId: 'spear',
          },
          {
            name: 'Solerite talon and Infernus firepike',
            pieces: ['Solerite talon', 'Infernus firepike'],
            choiceKey: 'models',
            optionId: 'axe',
          },
        ],
      },
    ])
  })

  it('separates a complete product of independent weapon choices', () => {
    const index = squadOf([
      {
        id: 'models',
        name: 'Wraiths',
        models: [
          loadout('claws-beamer', 'Wraith w/ claws and beamer', ['Vicious claws', 'Transdimensional beamer']),
          loadout('claws-caster', 'Wraith w/ claws and particle caster', ['Vicious claws', 'Particle caster']),
          loadout('claws', 'Wraith w/ claws', ['Vicious claws']),
          loadout('coils', 'Wraith w/ coils', ['Whip coils']),
          loadout('coils-beamer', 'Wraith w/ coils and beamer', ['Whip coils', 'Transdimensional beamer']),
          loadout('coils-caster', 'Wraith w/ coils and particle caster', ['Whip coils', 'Particle caster']),
        ],
      },
    ])

    expect(kindsOf(index).map((kind) => ({ name: kind.name, rows: kind.rows }))).toEqual([
      {
        name: 'Wraith',
        rows: [
          {
            name: 'Vicious claws',
            choiceKey: 'models',
            optionId: 'claws-beamer',
            alternatives: [
              { choiceKey: 'models', optionId: 'claws-caster' },
              { choiceKey: 'models', optionId: 'claws' },
            ],
          },
          {
            name: 'Transdimensional beamer',
            choiceKey: 'models',
            optionId: 'claws-beamer',
            alternatives: [{ choiceKey: 'models', optionId: 'coils-beamer' }],
          },
          {
            name: 'Particle caster',
            choiceKey: 'models',
            optionId: 'claws-caster',
            alternatives: [{ choiceKey: 'models', optionId: 'coils-caster' }],
          },
          {
            name: 'Whip coils',
            choiceKey: 'models',
            optionId: 'coils',
            alternatives: [
              { choiceKey: 'models', optionId: 'coils-beamer' },
              { choiceKey: 'models', optionId: 'coils-caster' },
            ],
          },
        ],
      },
    ])
  })

  it('groups linked profiles while keeping the champion separate', () => {
    const index = squadOf([
      {
        id: 'models',
        name: 'Models',
        models: [
          loadout('regular', 'Trooper', ['Rifle', 'Knife']),
          loadout('special', 'Trooper w/ cannon', ['Cannon', 'Knife']),
          loadout('champion', 'Champion', ['Sword']),
        ],
      },
    ])
    index.shared.set('trooper-profile', { id: 'trooper-profile', name: 'Trooper', typeName: 'Unit' })
    index.shared.set('champion-profile', { id: 'champion-profile', name: 'Champion', typeName: 'Unit' })
    for (const id of ['regular', 'special', 'champion']) {
      index.definitions.get(id)!.infoLinks = [
        { id: `${id}-link`, type: 'profile', targetId: id === 'champion' ? 'champion-profile' : 'trooper-profile' },
      ]
    }

    expect(kindsOf(index).map((kind) => ({ name: kind.name, members: kind.members.map((member) => member.id) }))).toEqual([
      { name: 'Trooper', members: ['regular', 'special'] },
      { name: 'Champion', members: ['champion'] },
    ])
  })

  it('keeps a linked-profile leader’s nested equipment separate from ordinary loadouts', () => {
    const index = squadOf([
      {
        id: 'models',
        name: 'Models',
        models: [
          loadout('regular', 'Trooper w/ rifle', ['Rifle', 'Knife']),
          loadout('special', 'Trooper w/ cannon', ['Cannon', 'Knife']),
          {
            ...loadout('leader', 'Leader', []),
            selectionEntryGroups: [
              {
                id: 'leader-weapons',
                name: 'Weapons',
                defaultSelectionEntryId: 'leader-rifle',
                constraints: [{ id: 'leader-max', type: 'max', field: 'selections', scope: 'parent', value: 1 }],
                selectionEntries: [
                  { id: 'leader-rifle', name: 'Rifle', type: 'upgrade' },
                  { id: 'leader-pistol', name: 'Pistol', type: 'upgrade' },
                ],
              },
            ],
          },
        ],
      },
    ])
    index.shared.set('stats', { id: 'stats', name: 'Trooper', typeName: 'Unit' })
    for (const id of ['regular', 'special', 'leader'])
      index.definitions.get(id)!.infoLinks = [{ id: `${id}-stats`, type: 'profile', targetId: 'stats' }]

    expect(kindsOf(index).map((kind) => kind.members.map((member) => member.id))).toEqual([['regular', 'special'], ['leader']])
  })

  it('keeps a standing leader separate when its linked stats match editable variants', () => {
    const index = squadOf([
      {
        id: 'models',
        name: 'Models',
        models: [loadout('regular', 'Trooper w/ rifle', ['Rifle', 'Knife']), loadout('special', 'Trooper w/ cannon', ['Cannon', 'Knife'])],
      },
    ])
    const leader = {
      ...loadout('leader', 'Leader', ['Rifle', 'Knife']),
      constraints: mandatory('leader-min'),
      infoLinks: [{ id: 'leader-stats', type: 'profile' as const, targetId: 'stats' }],
    }
    index.definitions.get('squad')!.selectionEntries = [leader]
    index.definitions.set('leader', leader)
    for (const weapon of leader.selectionEntries) index.definitions.set(weapon.id, weapon)
    index.shared.set('stats', { id: 'stats', name: 'Trooper', typeName: 'Unit' })
    for (const id of ['regular', 'special'])
      index.definitions.get(id)!.infoLinks = [{ id: `${id}-stats`, type: 'profile', targetId: 'stats' }]
    expect(kindsOf(index).map((kind) => kind.members.map((member) => member.id))).toEqual([['leader'], ['regular', 'special']])
  })

  it('leaves loadouts two of which carry the same weapon as the catalogue wrote them', () => {
    const index = squadOf([
      {
        id: 'models',
        name: 'Warriors',
        models: [
          loadout('flayer', 'Warrior w/ gauss flayer', ['Gauss flayer']),
          loadout('spare', 'Warrior w/ spare gauss flayer', ['Gauss flayer']),
        ],
      },
    ])

    expect(kindsOf(index).map((kind) => kind.name)).toEqual(['Warrior w/ gauss flayer', 'Warrior w/ spare gauss flayer'])
  })

  /** Nothing gathers models the catalogue does name a profile for. */
  it('keeps a kind the catalogue names a profile for apart from the rest', () => {
    const index = squadOf([
      {
        id: 'models',
        name: 'Warriors',
        models: [
          loadout('leader', 'Warrior w/ staff', ['Staff', 'Close combat weapon'], 'Leader'),
          loadout('flayer', 'Warrior w/ gauss flayer', ['Gauss flayer', 'Close combat weapon']),
          loadout('reaper', 'Warrior w/ gauss reaper', ['Gauss reaper', 'Close combat weapon']),
        ],
      },
    ])

    expect(kindsOf(index).map((kind) => kind.name)).toEqual(['Warrior w/ staff', 'Warrior'])
  })
})

/**
 * A model the data insists on is no choice, so nothing reading the choices reports it.
 * Read that way, an Eradicator Squad was two Eradicators and no sergeant: the one model
 * the squad cannot be without was the one model its datasheet never drew.
 */
describe('models the datasheet stands in the unit itself', () => {
  const model = (id: string, name: string, weapons: readonly string[], profile: string, constraints: Constraint[]) => ({
    id,
    name,
    type: 'model' as const,
    profiles: [{ id: `${id}-profile`, name: profile, typeName: 'Unit' }],
    constraints,
    selectionEntries: weapons.map((weapon, position) => ({
      id: `${id}-${position}`,
      name: weapon,
      type: 'upgrade' as const,
      constraints: mandatory(`${id}-${position}-min`),
    })),
  })

  const bounded = (id: string, minimum: number, maximum: number): Constraint[] => [
    { id: `${id}-min`, type: 'min', value: minimum, field: 'selections', scope: 'parent' },
    { id: `${id}-max`, type: 'max', value: maximum, field: 'selections', scope: 'parent' },
  ]

  const squad = indexOf({
    sharedSelectionEntries: [
      {
        id: 'squad',
        name: 'Eradicator Squad',
        type: 'unit',
        selectionEntryGroups: [
          {
            id: 'models',
            name: 'Eradicators',
            constraints: bounded('models', 3, 6),
            selectionEntries: [
              model('sergeant', 'Eradicator Sergeant', ['Melta rifle', 'Bolt pistol'], 'Eradicator Sergeant', bounded('sergeant', 1, 1)),
              model('trooper', 'Eradicator', ['Melta rifle', 'Bolt pistol'], 'Eradicator Squad', bounded('trooper', 0, 5)),
              model('melta', 'Eradicator with Multi-melta', ['Multi-melta', 'Bolt pistol'], 'Eradicator Squad', bounded('melta', 0, 1)),
            ],
          },
        ],
      },
    ],
  })

  const kinds = modelKindsOf('squad', buildUnit('squad', squad)!.selection, squad)

  it('draws a model the squad cannot be without, counted from the selection', () => {
    expect(kinds.map((kind) => kind.name)).toEqual(['Eradicator Sergeant', 'Eradicator'])
    expect(kinds[0]?.members).toEqual([{ id: 'sergeant', choiceKey: null, baseCount: 1 }])
    expect(kinds[0]?.fixed.map((piece) => piece.name)).toEqual(['Melta rifle', 'Bolt pistol'])
  })

  /** Nothing about him is the player's to change, so he holds no row and no choice. */
  it('leaves such a model no rows to pick between', () => {
    expect(kinds[0]?.rows).toEqual([])
  })

  it('lists the pieces inside a composite wargear option', () => {
    const index = indexOf({
      sharedSelectionEntries: [
        {
          id: 'composite-squad',
          name: 'Squad',
          type: 'unit',
          selectionEntries: [
            {
              id: 'veteran',
              name: 'Veteran',
              type: 'model',
              profiles: [{ id: 'veteran-profile', name: 'Veteran', typeName: 'Unit' }],
              constraints: mandatory('veteran-min'),
              selectionEntryGroups: [
                {
                  id: 'weapon',
                  name: 'Weapon',
                  defaultSelectionEntryId: 'hammer',
                  constraints: bounded('weapon', 1, 1),
                  selectionEntries: [
                    {
                      id: 'hammer',
                      name: 'Heavy thunder hammer',
                      type: 'upgrade',
                      profiles: [{ id: 'hammer-profile', name: 'Heavy thunder hammer' }],
                    },
                    {
                      id: 'sword-and-shield',
                      name: 'Power weapon and Astartes shield',
                      type: 'upgrade',
                      selectionEntries: [
                        { id: 'sword', name: 'Power weapon', type: 'upgrade', constraints: mandatory('sword-min') },
                        { id: 'shield', name: 'Astartes shield', type: 'upgrade', constraints: mandatory('shield-min') },
                      ],
                    },
                  ],
                },
              ],
            },
          ],
          selectionEntryGroups: [
            {
              id: 'extras',
              name: 'Extras',
              constraints: bounded('extras', 0, 1),
              selectionEntries: [
                { id: 'banner', name: 'Banner', type: 'upgrade' },
                { id: 'relic', name: 'Relic', type: 'upgrade' },
              ],
            },
          ],
        },
      ],
    })
    const rows = modelKindsOf('composite-squad', buildUnit('composite-squad', index)!.selection, index).flatMap((kind) => kind.rows)

    expect(rows.map((row) => [row.name, row.optionId, row.pieces])).toEqual([
      ['Heavy thunder hammer', 'hammer', undefined],
      ['Power weapon and Astartes shield', 'sword-and-shield', ['Power weapon', 'Astartes shield']],
    ])
  })

  it("leaves a model's default answer to a choice it owns out of its fixed wargear", () => {
    // A sergeant's default laspistol and chainsword are one of the combinations below,
    // not something he carries whatever is chosen beside them.
    const index = indexOf({
      sharedSelectionEntries: [
        {
          id: 'troops',
          name: 'Shock Troops',
          type: 'unit',
          selectionEntries: [
            {
              id: 'trooper',
              name: 'Shock Trooper',
              type: 'model',
              profiles: [{ id: 'trooper-profile', name: 'Shock Trooper', typeName: 'Unit' }],
              constraints: bounded('trooper', 4, 9),
              selectionEntryGroups: [
                {
                  id: 'trooper-weapon',
                  name: 'Weapon',
                  defaultSelectionEntryId: 'lasgun',
                  constraints: bounded('trooper-weapon', 1, 1),
                  selectionEntries: [
                    { id: 'lasgun', name: 'Lasgun', type: 'upgrade' },
                    { id: 'flamer', name: 'Flamer', type: 'upgrade' },
                  ],
                },
              ],
            },
            {
              id: 'sergeant',
              name: 'Sergeant',
              type: 'model',
              profiles: [{ id: 'sergeant-profile', name: 'Sergeant', typeName: 'Unit' }],
              constraints: mandatory('sergeant-min'),
              selectionEntries: [{ id: 'grenades', name: 'Frag grenades', type: 'upgrade', constraints: mandatory('grenades-min') }],
              selectionEntryGroups: [
                {
                  id: 'options',
                  name: 'Wargear Options',
                  defaultSelectionEntryId: 'laspistol-and-chainsword',
                  constraints: bounded('options', 1, 1),
                  selectionEntries: [
                    {
                      id: 'laspistol-and-chainsword',
                      name: 'Laspistol and chainsword',
                      type: 'upgrade',
                      selectionEntries: [
                        { id: 'laspistol', name: 'Laspistol', type: 'upgrade', constraints: mandatory('laspistol-min') },
                        { id: 'chainsword', name: 'Chainsword', type: 'upgrade', constraints: mandatory('chainsword-min') },
                      ],
                    },
                    {
                      id: 'bolt-pistol-and-chainsword',
                      name: 'Bolt pistol and chainsword',
                      type: 'upgrade',
                      selectionEntries: [
                        { id: 'bolt-pistol', name: 'Bolt pistol', type: 'upgrade', constraints: mandatory('bolt-pistol-min') },
                        { id: 'chainsword-2', name: 'Chainsword', type: 'upgrade', constraints: mandatory('chainsword-2-min') },
                      ],
                    },
                  ],
                },
              ],
            },
          ],
        },
      ],
    })
    const sergeant = modelKindsOf('troops', buildUnit('troops', index)!.selection, index).find((kind) => kind.name === 'Sergeant')

    expect(sergeant?.fixed.map((piece) => piece.name)).toEqual(['Frag grenades'])
    expect(sergeant?.rows.map((row) => row.name)).toEqual(['Laspistol and chainsword', 'Bolt pistol and chainsword'])
  })

  /**
   * The rank and file are one kind however the catalogue files their weapons, and the
   * plain entry beside the loadouts is what they are called. The profile is no help:
   * an eleventh-edition datasheet names it after the squad.
   */
  it('gathers the rank and file with the loadouts one of them may take', () => {
    expect(kinds[1]?.members).toEqual([
      { id: 'trooper', choiceKey: 'models', baseCount: 0 },
      { id: 'melta', choiceKey: 'models', baseCount: 0 },
    ])
    expect(kinds[1]?.rows.map((row) => row.name)).toEqual(['Melta rifle', 'Multi-melta'])
  })

  /**
   * A group offering one model and insisting on it asks the player nothing, so it is
   * reported as no choice at all — and the Fire Coordinator standing in a Krieg Heavy
   * Weapons Squad was drawn nowhere.
   */
  const heavyWeapons = (extras: Catalogue['sharedSelectionEntryGroups'] = []) =>
    indexOf({
      sharedSelectionEntries: [
        {
          id: 'squad',
          name: 'Heavy Weapons Squad',
          type: 'unit',
          selectionEntryGroups: [
            {
              id: 'gunners',
              name: 'Gunners',
              constraints: bounded('gunners', 2, 2),
              selectionEntries: [
                model('lascannon', 'Gunner w/ lascannon', ['Lascannon'], 'Gunner', bounded('lascannon', 0, 2)),
                model('mortar', 'Gunner w/ mortar', ['Mortar'], 'Gunner', bounded('mortar', 0, 2)),
              ],
            },
            ...extras,
          ],
        },
      ],
    })

  it('draws a model whose group leaves the player nothing to answer', () => {
    const index = heavyWeapons([
      {
        id: 'coordinator',
        name: 'Fire Coordinator',
        selectionEntries: [model('fire', 'Fire Coordinator', ['Laspistol'], 'Fire Coordinator', bounded('fire', 1, 1))],
      },
    ])

    expect(modelKindsOf('squad', buildUnit('squad', index)!.selection, index).map((kind) => kind.name)).toEqual([
      'Fire Coordinator',
      'Gunner',
    ])
  })

  /**
   * A catalogue can bundle a whole squad size into one upgrade — a Jakhals pack is
   * written as "8 chainblades", with the eight Jakhals inside it — so the models are
   * a level below anything a choice names. Only the bundle the squad took: the models
   * inside the ones it passed over are cards for a squad it is not.
   */
  it('draws the models inside the bundle the squad took, and no others', () => {
    const index = heavyWeapons([
      {
        id: 'pack',
        name: 'Pack',
        defaultSelectionEntryId: 'eight',
        constraints: bounded('pack', 1, 1),
        selectionEntries: [
          {
            id: 'eight',
            name: '8 chainblades',
            type: 'upgrade',
            selectionEntries: [model('jakhal', 'Jakhal', ['Chainblades'], 'Jakhal', bounded('jakhal', 8, 8))],
          },
          {
            id: 'four',
            name: '4 mauler chainblades',
            type: 'upgrade',
            selectionEntries: [model('mauler', 'Jakhal w/ mauler chainblade', ['Mauler chainblade'], 'Mauler', bounded('mauler', 4, 4))],
          },
        ],
      },
    ])
    const packed = modelKindsOf('squad', buildUnit('squad', index)!.selection, index)

    expect(packed.map((kind) => kind.name)).toEqual(['Jakhal', 'Gunner'])
    expect(packed[0]?.members).toEqual([{ id: 'jakhal', choiceKey: null, baseCount: 8, within: { choiceKey: 'pack', optionId: 'eight' } }])
  })

  /**
   * A weapon only some of a kind carry, held by a model the data stands rather than one
   * a choice offers, is counted from however many of that model there are. An ordinary
   * Tactical Marine's boltgun is the case — his squadmates gave theirs up for a flamer
   * or a lascannon — and naming it nowhere left a ten-man squad reading as though only
   * the sergeant had one.
   */
  it('states a weapon only some of a standing kind carry, counted from those models', () => {
    const specialist = (id: string, name: string, weapons: [string, string][]) => ({
      id,
      name,
      type: 'model' as const,
      profiles: [{ id: `${id}-profile`, name: 'Tactical Squad', typeName: 'Unit' }],
      constraints: [{ id: `${id}-max`, type: 'max' as const, value: 1, field: 'selections', scope: 'parent' }],
      selectionEntries: [{ id: `${id}-pistol`, name: 'Bolt pistol', type: 'upgrade' as const, constraints: mandatory(`${id}-pistol-min`) }],
      selectionEntryGroups: [
        {
          id: `${id}-weapon`,
          name: 'Weapon',
          constraints: bounded(`${id}-weapon`, 1, 1),
          defaultSelectionEntryId: weapons[0]?.[0],
          selectionEntries: weapons.map(([weaponId, weaponName]) => ({ id: weaponId, name: weaponName, type: 'upgrade' as const })),
        },
      ],
    })
    const index = indexOf({
      sharedSelectionEntries: [
        {
          id: 'squad',
          name: 'Tactical Squad',
          type: 'unit',
          selectionEntryGroups: [
            {
              id: 'models',
              name: 'Tactical Marines',
              constraints: bounded('models', 10, 10),
              defaultSelectionEntryId: 'marine',
              selectionEntries: [
                model('marine', 'Tactical Marine', ['Bolt pistol', 'Boltgun'], 'Tactical Squad', bounded('marine', 7, 9)),
                model('sergeant', 'Tactical Marine Sergeant', ['Bolt pistol', 'Chainsword'], 'Sergeant', bounded('sergeant', 1, 1)),
                specialist('special', 'Tactical Marine w/ special weapon', [
                  ['flamer', 'Flamer'],
                  ['meltagun', 'Meltagun'],
                ]),
                specialist('heavy', 'Tactical Marine w/ heavy weapon', [
                  ['heavy-bolter', 'Heavy bolter'],
                  ['lascannon', 'Lascannon'],
                ]),
              ],
            },
          ],
        },
      ],
    })
    const marines = modelKindsOf('squad', buildUnit('squad', index)!.selection, index).find((kind) => kind.name === 'Tactical Marine')

    expect(marines?.fixed).toEqual([{ name: 'Bolt pistol' }, { name: 'Boltgun', count: 9 }])
    expect(marines?.rows.map((row) => row.name)).toEqual(['Flamer', 'Meltagun', 'Heavy bolter', 'Lascannon'])
  })

  /**
   * A catalogue can file a model's whole loadout in one group and leave the player a
   * choice of a single item out of it. Reading the group as the choice's own took a
   * Pathfinder Shas'ui's pulse carbine and pistol away with the grenade launcher he
   * may add, and the team's card counted nine carbines for ten models carrying one.
   */
  it('keeps the wargear a group holds beside the one item that group offers', () => {
    const index = indexOf({
      sharedSelectionEntries: [
        {
          id: 'team',
          name: 'Pathfinder Team',
          type: 'unit',
          selectionEntries: [
            {
              id: 'shasui',
              name: "Pathfinder Shas'ui",
              type: 'model',
              profiles: [{ id: 'shasui-profile', name: "Pathfinder Shas'ui", typeName: 'Unit' }],
              constraints: mandatory('shasui-min'),
              selectionEntryGroups: [
                {
                  id: 'shasui-wargear',
                  name: 'Wargear',
                  selectionEntries: [
                    { id: 'shasui-carbine', name: 'Pulse carbine', type: 'upgrade', constraints: mandatory('shasui-carbine-min') },
                    { id: 'shasui-pistol', name: 'Pulse pistol', type: 'upgrade', constraints: mandatory('shasui-pistol-min') },
                    {
                      id: 'launcher',
                      name: 'Grenade launcher',
                      type: 'upgrade',
                      constraints: [{ id: 'launcher-max', type: 'max', value: 1, field: 'selections', scope: 'parent' }],
                    },
                  ],
                },
              ],
            },
          ],
          selectionEntryGroups: [
            {
              id: 'models',
              name: 'Pathfinders',
              constraints: bounded('models', 9, 9),
              defaultSelectionEntryId: 'pathfinder',
              selectionEntries: [
                model('pathfinder', 'Pathfinder', ['Pulse carbine', 'Pulse pistol'], 'Pathfinders', bounded('pathfinder', 6, 9)),
              ],
            },
            {
              id: 'special',
              name: 'Special Weapons',
              constraints: bounded('special', 0, 3),
              selectionEntries: [
                model('ion', 'Pathfinder w/ ion rifle', ['Ion rifle', 'Pulse pistol'], 'Pathfinders', bounded('ion', 0, 3)),
                model('rail', 'Pathfinder w/ rail rifle', ['Rail rifle', 'Pulse pistol'], 'Pathfinders', bounded('rail', 0, 3)),
              ],
            },
          ],
        },
      ],
    })
    const team = modelKindsOf('team', buildUnit('team', index)!.selection, index)
    const shasui = team.find((kind) => kind.name === "Pathfinder Shas'ui")

    expect(shasui?.fixed).toEqual([{ name: 'Pulse carbine' }, { name: 'Pulse pistol' }])
    expect(shasui?.rows.map((row) => row.name)).toEqual(['Grenade launcher'])
    expect(team.find((kind) => kind.name === 'Pathfinder')?.fixed).toEqual([{ name: 'Pulse pistol' }, { name: 'Pulse carbine', count: 9 }])
  })

  /**
   * A datasheet whose loadouts are fixed per squad size asks the player nothing at all,
   * and the rules source describes it better — it names the weapons and abilities a
   * card needs. Standing models are what completes a set of cards, not what starts one,
   * so saying nothing here is still how that reading gets asked for.
   */
  it('says nothing about a datasheet that offers no choice at all', () => {
    const index = indexOf({
      sharedSelectionEntries: [
        {
          id: 'squad',
          name: 'Ancestor Guard',
          type: 'unit',
          selectionEntryGroups: [
            {
              id: 'models',
              name: 'Guard',
              constraints: bounded('models', 1, 1),
              selectionEntries: [model('guard', 'Ancestor', ['Rifle'], 'Ancestor', bounded('guard', 1, 1))],
            },
          ],
        },
      ],
    })

    expect(modelKindsOf('squad', buildUnit('squad', index)!.selection, index)).toEqual([])
  })
})

it('counts a two-model team once on the card', () => {
  const index = indexOf({
    sharedSelectionEntries: [
      {
        id: 'recon',
        name: 'Recon Squad',
        type: 'unit',
        selectionEntryGroups: [
          {
            id: 'troopers',
            name: '9 Recon Troopers',
            defaultSelectionEntryId: 'rifleman',
            constraints: [
              { id: 'troopers-min', type: 'min', value: 9, field: 'selections', scope: 'parent' },
              { id: 'troopers-max', type: 'max', value: 9, field: 'selections', scope: 'parent' },
            ],
            selectionEntries: [
              {
                id: 'rifleman',
                name: 'Recon Trooper w/ Lasgun',
                type: 'model',
                constraints: [
                  { id: 'rifleman-min', type: 'min', value: 3, field: 'selections', scope: 'parent' },
                  { id: 'rifleman-max', type: 'max', value: 9, field: 'selections', scope: 'parent' },
                ],
                selectionEntries: [{ id: 'lasgun', name: 'Lasgun', type: 'upgrade', constraints: mandatory('lasgun-min') }],
              },
              {
                id: 'voxman',
                name: 'Recon Trooper w/ Vox-caster',
                type: 'model',
                constraints: [{ id: 'voxman-max', type: 'max', value: 1, field: 'selections', scope: 'parent' }],
                selectionEntries: [{ id: 'vox', name: 'Vox-caster', type: 'upgrade', constraints: mandatory('vox-min') }],
              },
              {
                id: 'team',
                name: 'Weapons Team',
                type: 'upgrade',
                constraints: [{ id: 'team-max', type: 'max', value: 1, field: 'selections', scope: 'parent' }],
                selectionEntries: [
                  {
                    id: 'gunner',
                    name: 'Recon Trooper w/ Missile launcher',
                    type: 'model',
                    constraints: mandatory('gunner-min'),
                    selectionEntries: [
                      { id: 'launcher', name: 'Missile launcher', type: 'upgrade', constraints: mandatory('launcher-min') },
                    ],
                  },
                  {
                    id: 'loader',
                    name: 'Recon Trooper w/ Laspistol',
                    type: 'model',
                    constraints: mandatory('loader-min'),
                    selectionEntries: [{ id: 'laspistol', name: 'Laspistol', type: 'upgrade', constraints: mandatory('laspistol-min') }],
                  },
                ],
              },
            ],
          },
        ],
      },
    ],
  })
  const built = buildUnit('recon', index, 9, undefined, { spreads: { troopers: { team: 1 } } })!
  const choices = built.choices.map((choice) => ({
    ...choice,
    options: choice.options.map((option) => ({
      ...option,
      pieceCounts: choiceOptionWargear(choice.key, option.id, built.selection, index),
    })),
  }))

  expect(heldWargear(modelKindsOf('recon', built.selection, index), choices, wargearOf(built.selection, index))).toEqual(
    expect.arrayContaining([
      { name: 'Missile launcher', count: 1 },
      { name: 'Laspistol', count: 1 },
    ]),
  )
})

describe('a model that carries two of one weapon', () => {
  const carrying = (id: string, name: string, weapons: readonly [string, number][], constraints: Constraint[], profile?: string) => ({
    id,
    name,
    type: 'model' as const,
    ...(profile ? { profiles: [{ id: `${id}-profile`, name: profile, typeName: 'Unit' }] } : {}),
    constraints,
    selectionEntries: weapons.map(([weapon, count], position) => ({
      id: `${id}-${position}`,
      name: weapon,
      type: 'upgrade' as const,
      constraints: [
        { id: `${id}-${position}-min`, type: 'min' as const, value: count, field: 'selections', scope: 'parent' },
        { id: `${id}-${position}-max`, type: 'max' as const, value: count, field: 'selections', scope: 'parent' },
      ],
    })),
  })
  const most = (id: string, value: number): Constraint[] => [{ id: `${id}-max`, type: 'max', value, field: 'selections', scope: 'parent' }]
  const exactly = (id: string, value: number): Constraint[] => [
    { id: `${id}-min`, type: 'min', value, field: 'selections', scope: 'parent' },
    ...most(id, value),
  ]
  const heldBy = (index: ReturnType<typeof indexOf>, spreads: Record<string, number>) => {
    const built = buildUnit('squad', index, undefined, undefined, { spreads: { models: spreads } })!
    return heldWargear(modelKindsOf('squad', built.selection, index), built.choices, wargearOf(built.selection, index))
  }

  it('counts both of the weapons a Sanctifier with two hand flamers carries', () => {
    const index = indexOf({
      sharedSelectionEntries: [
        {
          id: 'squad',
          name: 'Sanctifiers',
          type: 'unit',
          selectionEntryGroups: [
            {
              id: 'models',
              name: 'Sanctifiers',
              selectionEntries: [
                carrying('single', 'Sanctifier w/ hand flamer', [['Hand flamer', 1]], exactly('single', 3)),
                carrying('twin', 'Sanctifier w/ two hand flamers', [['Hand flamer', 2]], most('twin', 1)),
              ],
            },
          ],
        },
      ],
    })
    expect(heldBy(index, { twin: 1 })).toContainEqual({ name: 'Hand flamer', count: 5 })
  })

  it('counts each loadout of one kind by what that loadout carries', () => {
    const index = indexOf({
      sharedSelectionEntries: [
        {
          id: 'squad',
          name: 'Tankbustas',
          type: 'unit',
          selectionEntryGroups: [
            {
              id: 'models',
              name: 'Tankbustas',
              selectionEntries: [
                carrying('twin', 'Tankbusta w/ two launchas', [['Launcha', 2]], most('twin', 1), 'Tankbusta'),
                carrying(
                  'pulsa',
                  'Tankbusta w/ pulsa rokkit',
                  [
                    ['Launcha', 1],
                    ['Pulsa rokkit', 1],
                  ],
                  most('pulsa', 1),
                  'Tankbusta',
                ),
              ],
            },
          ],
        },
      ],
    })

    expect(heldBy(index, { twin: 1, pulsa: 1 })).toContainEqual({ name: 'Launcha', count: 3 })
  })
})

describe('a leader who carries the weapon his squad took', () => {
  // Einhyr Hearthguard: the Hesyr shares his squad's profile and carries whichever ranged weapon the squad took. The data
  // offers him the plasma gun alone while the squad holds plasma guns, so his is no choice of his; once the squad takes
  // disintegrators, both are offered to him. His crest is a choice of his own, which keeps him a model apart from his squad.
  const most = (id: string, value: number): Constraint[] => [{ id: `${id}-max`, type: 'max', value, field: 'selections', scope: 'parent' }]
  const exactly = (id: string, value: number): Constraint[] => [
    { id: `${id}-min`, type: 'min', value, field: 'selections', scope: 'parent' },
    ...most(id, value),
  ]
  const squadHolds = (childId: string) => ({
    type: 'greaterThan' as const,
    value: 0,
    field: 'selections',
    scope: 'hearthguard',
    childId,
    shared: true,
    includeChildSelections: true,
  })
  const profile = (id: string) => [{ id: `${id}-profile`, name: 'Einhyr Hearthguard', typeName: 'Unit' }]
  const launcher = (id: string) => ({ id, name: 'Grenade launcher', type: 'upgrade' as const, constraints: exactly(id, 1) })
  const index = indexOf({
    sharedSelectionEntries: [
      {
        id: 'hearthguard',
        name: 'Einhyr Hearthguard',
        type: 'unit',
        selectionEntries: [
          {
            id: 'hesyr',
            name: 'Hesyr',
            type: 'model',
            profiles: profile('hesyr'),
            constraints: exactly('hesyr', 1),
            selectionEntries: [launcher('hesyr-launcher')],
            selectionEntryGroups: [
              {
                id: 'hesyr-crest',
                name: 'Crest',
                defaultSelectionEntryId: 'weavefield',
                constraints: exactly('hesyr-crest', 1),
                selectionEntries: [
                  { id: 'weavefield', name: 'Weavefield crest', type: 'upgrade', constraints: most('weavefield', 1) },
                  { id: 'teleport', name: 'Teleport crest', type: 'upgrade', constraints: most('teleport', 1) },
                ],
              },
              {
                id: 'hesyr-ranged',
                name: 'Ranged weapon',
                defaultSelectionEntryId: 'hesyr-plasma',
                constraints: exactly('hesyr-ranged', 1),
                selectionEntries: [
                  {
                    id: 'hesyr-plasma',
                    name: 'Plasma gun',
                    type: 'upgrade',
                    hidden: true,
                    constraints: exactly('hesyr-plasma', 0),
                    modifiers: [
                      { type: 'set', field: 'hidden', value: false },
                      { type: 'set', field: 'hesyr-plasma-min', value: 1, conditions: [squadHolds('trooper-plasma')] },
                      { type: 'set', field: 'hesyr-plasma-max', value: 1, conditions: [squadHolds('trooper-plasma')] },
                    ],
                  },
                  {
                    id: 'hesyr-disintegrator',
                    name: 'Disintegrator',
                    type: 'upgrade',
                    hidden: true,
                    constraints: exactly('hesyr-disintegrator', 0),
                    modifierGroups: [
                      {
                        conditions: [squadHolds('trooper-disintegrator')],
                        modifiers: [
                          { type: 'set', field: 'hesyr-disintegrator-min', value: 1 },
                          { type: 'set', field: 'hesyr-disintegrator-max', value: 1 },
                          { type: 'set', field: 'hidden', value: false },
                        ],
                      },
                    ],
                  },
                ],
              },
            ],
          },
        ],
        selectionEntryGroups: [
          {
            id: 'troopers',
            name: '4-9 Hearthguard',
            defaultSelectionEntryId: 'trooper',
            constraints: [
              { id: 'troopers-min', type: 'min', value: 4, field: 'selections', scope: 'parent' },
              { id: 'troopers-max', type: 'max', value: 9, field: 'selections', scope: 'parent' },
            ],
            selectionEntries: [
              {
                id: 'trooper',
                name: 'Einhyr Hearthguard',
                type: 'model',
                profiles: profile('trooper'),
                selectionEntries: [{ ...launcher('trooper-launcher'), collective: true }],
                selectionEntryGroups: [
                  {
                    id: 'trooper-ranged',
                    name: 'Squad ranged weapon',
                    defaultSelectionEntryId: 'trooper-plasma',
                    constraints: exactly('trooper-ranged', 1),
                    selectionEntries: [
                      {
                        id: 'trooper-plasma',
                        name: 'Plasma gun',
                        type: 'upgrade',
                        collective: true,
                        constraints: most('trooper-plasma', 1),
                      },
                      {
                        id: 'trooper-disintegrator',
                        name: 'Disintegrator',
                        type: 'upgrade',
                        collective: true,
                        constraints: most('trooper-disintegrator', 1),
                      },
                    ],
                  },
                ],
              },
            ],
          },
        ],
      },
    ],
  })
  const held = (models: number, weapon: 'trooper-plasma' | 'trooper-disintegrator') => {
    const other = weapon === 'trooper-plasma' ? 'trooper-disintegrator' : 'trooper-plasma'
    const spreads = { 'troopers/trooper/trooper-ranged': { [weapon]: models - 1, [other]: 0 } }
    const built = buildUnit('hearthguard', index, models, undefined, { spreads })!
    const pieces = heldWargear(modelKindsOf('hearthguard', built.selection, index), built.choices, wargearOf(built.selection, index))
    return Object.fromEntries(pieces.map((piece) => [piece.name, piece.count]))
  }

  it.each([5, 10])('counts the Hesyr’s plasma gun beside his squad’s at %i models', (models) => {
    expect(held(models, 'trooper-plasma')).toEqual({ 'Grenade launcher': models, 'Plasma gun': models, 'Weavefield crest': 1 })
  })

  // Here the squad's row already counts the Hesyr through his own choice, so his weapon must not be added again.
  it.each([5, 10])('counts the Hesyr’s disintegrator once at %i models', (models) => {
    expect(held(models, 'trooper-disintegrator')).toEqual({ 'Grenade launcher': models, Disintegrator: models, 'Weavefield crest': 1 })
  })
})

// A sergeant's heavy weapon brings the crewman who carries it, drawn with the squad's profile: the option's row counts
// the launcher, and the crewman standing inside it must not add his as well. A launcher outside any group is a choice of
// its own, keyed by the launcher itself.
it.each(['in a group', 'on its own'] as const)('counts a crewman inside a launcher chosen %s through its row alone', (offered) => {
  const squadProfile = (id: string) => [{ id: `${id}-profile`, name: 'Squad', typeName: 'Unit' }]
  const one = (id: string) => [
    { id: `${id}-min`, type: 'min' as const, value: 1, field: 'selections', scope: 'parent' },
    { id: `${id}-max`, type: 'max' as const, value: 1, field: 'selections', scope: 'parent' },
  ]
  const launcher = (constraints: Constraint[]): SelectionEntry => ({
    id: 'launcher',
    name: 'Missile launcher',
    type: 'upgrade',
    constraints,
    selectionEntries: [
      {
        id: 'crewman',
        name: 'Crewman',
        type: 'model',
        profiles: squadProfile('crewman'),
        constraints: one('crewman'),
        selectionEntries: [{ id: 'crew-launcher', name: 'Missile launcher', type: 'upgrade', constraints: one('crew-launcher') }],
      },
    ],
  })
  const index = indexOf({
    sharedSelectionEntries: [
      {
        id: 'squad',
        name: 'Squad',
        type: 'unit',
        selectionEntries: [
          {
            id: 'sergeant',
            name: 'Sergeant',
            type: 'model',
            profiles: squadProfile('sergeant'),
            constraints: one('sergeant'),
            ...(offered === 'in a group'
              ? {
                  selectionEntryGroups: [
                    {
                      id: 'heavy',
                      name: 'Heavy weapon',
                      defaultSelectionEntryId: 'launcher',
                      constraints: one('heavy'),
                      selectionEntries: [{ id: 'bolter', name: 'Bolter', type: 'upgrade' }, launcher([])],
                    },
                  ],
                }
              : { selectionEntries: [launcher([{ id: 'launcher-max', type: 'max', value: 1, field: 'selections', scope: 'parent' }])] }),
          },
          {
            id: 'marine',
            name: 'Marine',
            type: 'model',
            profiles: squadProfile('marine'),
            constraints: [{ id: 'marine-min', type: 'min', value: 4, field: 'selections', scope: 'parent' }],
            selectionEntryGroups: [
              {
                id: 'marine-weapon',
                name: 'Marine weapon',
                defaultSelectionEntryId: 'rifle',
                constraints: one('marine-weapon'),
                selectionEntries: [
                  { id: 'rifle', name: 'Rifle', type: 'upgrade' },
                  { id: 'flamer', name: 'Flamer', type: 'upgrade' },
                ],
              },
            ],
          },
        ],
      },
    ],
  })
  const built = buildUnit('squad', index)!
  // Nothing takes the optional launcher by default, so the sergeant is handed one with its crewman.
  const selection =
    offered === 'in a group'
      ? built.selection
      : {
          ...built.selection,
          selections: built.selection.selections?.map((model) =>
            model.id === 'sergeant'
              ? {
                  ...model,
                  selections: [
                    ...(model.selections ?? []),
                    {
                      id: 'launcher',
                      count: 1,
                      selections: [{ id: 'crewman', count: 1, selections: [{ id: 'crew-launcher', count: 1 }] }],
                    },
                  ],
                }
              : model,
          ),
        }
  const kinds = modelKindsOf('squad', selection, index)

  expect(kinds.flatMap((kind) => kind.rows.map((row) => row.name))).toContain('Missile launcher')
  expect(kinds.flatMap((kind) => kind.fixed.map((piece) => piece.name))).not.toContain('Missile launcher')
})
