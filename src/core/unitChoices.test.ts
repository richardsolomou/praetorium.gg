import { describe, expect, it } from 'vitest'
import { buildIndex, type CatalogueFile, type Modifier, type SelectionEntry } from './catalogue'
import { defaultSelection } from './expand'
import { hasWarlordToggle, isUnitCompositionChoice, unitChoices, unitToggles } from './unitChoices'

const system: CatalogueFile = { gameSystem: { id: 'gs', name: 'Test', costTypes: [{ id: 'pts', name: 'pts' }] } }
const limit = (id: string, type: 'min' | 'max', value: number) => ({ id, type, value, field: 'selections', scope: 'parent' })
const between = (id: string, min: number, max: number) => [limit(`${id}-min`, 'min', min), limit(`${id}-max`, 'max', max)]
const upgrade = (id: string, max = 1, extra: Partial<SelectionEntry> = {}): SelectionEntry => ({
  id,
  name: id,
  type: 'upgrade',
  constraints: [limit(`${id}-max`, 'max', max)],
  ...extra,
})
const model = (id: string, min: number, max: number, extra: Partial<SelectionEntry> = {}): SelectionEntry => ({
  id,
  name: id,
  type: 'model',
  constraints: between(id, min, max),
  ...extra,
})
const unit = (id: string, extra: Partial<SelectionEntry>): SelectionEntry => ({ id, name: id, type: 'unit', ...extra })

const index = buildIndex(
  [
    system,
    {
      catalogue: {
        id: 'cat',
        name: 'Test',
        sharedSelectionEntries: [
          unit('captain', {
            selectionEntries: [
              model('hero', 1, 1, {
                selectionEntries: [
                  upgrade('tokens', 2),
                  upgrade('halo', 3, { constraints: between('halo', 1, 3) }),
                  upgrade('hero-warlord', 1, { name: 'Warlord' }),
                  upgrade('sword', 1, { constraints: between('sword', 1, 1) }),
                  upgrade('cloak', 1, { constraints: [] }),
                ],
              }),
            ],
          }),
          unit('tank', {
            selectionEntryGroups: [
              { id: 'extras', name: 'Extras', selectionEntries: [upgrade('missile'), upgrade('bolter')] },
              {
                id: 'turret',
                name: 'Turret',
                constraints: [limit('turret-max', 'max', 1)],
                selectionEntryGroups: [
                  { id: 'mounts', name: 'Mounts', selectionEntries: [upgrade('cannon'), upgrade('laser')] },
                  {
                    id: 'pintles',
                    name: 'Pintles',
                    selectionEntries: [
                      upgrade('flamer', 1, { name: 'This model can be equipped with 1 flamer.' }),
                      upgrade('stubber', 1, { name: 'This model can be equipped with 1 stubber.' }),
                    ],
                  },
                ],
              },
            ],
          }),
          unit('squad', {
            selectionEntries: [
              model('sergeant', 1, 1, {
                selectionEntryGroups: [
                  {
                    id: 'kit',
                    name: 'Kit',
                    constraints: [limit('kit-max', 'max', 2)],
                    selectionEntries: [upgrade('knife', 2), upgrade('grenade', 2)],
                  },
                ],
              }),
              model('gunner', 0, 1, {
                selectionEntryGroups: [
                  {
                    id: 'weapon',
                    name: 'Weapon',
                    constraints: between('weapon', 1, 1),
                    selectionEntries: [upgrade('plasma'), upgrade('melta')],
                  },
                ],
              }),
              model('marine', 4, 9, {
                modifiers: [
                  {
                    type: 'add',
                    field: 'error',
                    value: 'One gun for the squad',
                    conditionGroups: [
                      {
                        type: 'and',
                        conditions: ['rifle', 'carbine'].map((childId) => ({
                          type: 'atLeast' as const,
                          value: 1,
                          field: 'selections',
                          scope: 'squad',
                          childId,
                        })),
                      },
                    ],
                  },
                  {
                    type: 'decrement',
                    field: 'marine-max',
                    value: 1,
                    conditions: [{ type: 'atLeast', value: 1, field: 'selections', scope: 'squad', childId: 'gunner' }],
                  } satisfies Modifier,
                ],
                selectionEntryGroups: [
                  {
                    id: 'gun',
                    name: 'Gun',
                    defaultSelectionEntryId: 'rifle',
                    constraints: between('gun', 1, 1),
                    selectionEntries: [upgrade('rifle'), upgrade('carbine')],
                  },
                ],
              }),
            ],
          }),
          unit('pack', {
            selectionEntryGroups: [
              {
                id: 'size',
                name: 'Pack size',
                constraints: between('size', 1, 1),
                selectionEntries: [
                  upgrade('five', 1, { selectionEntries: [model('five-bodies', 5, 5)] }),
                  upgrade('ten', 1, { selectionEntries: [model('ten-bodies', 10, 10)] }),
                ],
              },
            ],
          }),
          unit('berserks', {
            selectionEntryGroups: [
              {
                id: 'bodies',
                name: 'Bodies',
                constraints: between('bodies', 5, 10),
                selectionEntries: [model('berserk', 3, 10)],
                selectionEntryGroups: [
                  { id: 'alternates', name: 'Alternates', selectionEntries: [model('axeman', 0, 1), model('flail', 0, 2)] },
                ],
              },
            ],
          }),
          unit('trooper', { selectionEntries: [upgrade('trooper-warlord', 1, { name: 'Warlord', hidden: true })] }),
          unit('lord', { selectionEntries: [upgrade('lord-warlord', 1, { name: 'Warlord', constraints: between('lord-warlord', 1, 1) })] }),
        ],
      },
    },
  ],
  'rev',
)

const choicesOf = (id: string) => unitChoices(id, defaultSelection(id, index)!, index)
const option = (id: string, max: number, extra: object = {}) => ({ id, name: id, points: 0, count: 0, min: 0, max, ...extra })
const choice = (key: string, name: string, options: object[], extra: object = {}) => ({
  key,
  name,
  chosen: '',
  optional: true,
  room: 1,
  options,
  uniform: false,
  carried: false,
  owner: null,
  ...extra,
})
const owner = (id: string) => ({ owner: { id, name: id, profile: null } })

describe('isUnitCompositionChoice', () => {
  it.each([
    [' Unit Composition ', [], true],
    ['Wolf Pack', ['1 model', ' 10  Models '], true],
    ['Squad', [], false],
    ['Wolf Pack', ['5 models', 'Sergeant'], false],
    ['Wolf Pack', ['x5 models'], false],
    ['Wolf Pack', ['5 models each'], false],
  ])('reads %j with options %j as picking the squad size: %s', (name, options, expected) => {
    expect(isUnitCompositionChoice({ name, options: options.map((optionName) => ({ name: optionName })) })).toBe(expected)
  })
})

describe('unitToggles', () => {
  it.each([false, true])('finds the Warlord on the model a unit is made of, taken: %s', (selected) => {
    const hero = { id: 'hero', count: 1, selections: [{ id: 'halo', count: 1 }, ...(selected ? [{ id: 'hero-warlord', count: 1 }] : [])] }
    const toggles = unitToggles('captain', { id: 'captain', count: 1, selections: [hero] }, index)
    expect({ toggles, warlord: hasWarlordToggle(toggles) }).toEqual({
      toggles: [{ key: 'hero/hero-warlord', name: 'Warlord', selected }],
      warlord: selected,
    })
  })

  it('marks a Warlord the data insists on as required and taken', () => {
    const toggles = unitToggles('lord', defaultSelection('lord', index)!, index)
    expect({ toggles, warlord: hasWarlordToggle(toggles) }).toEqual({
      toggles: [{ key: 'lord-warlord', name: 'Warlord', selected: true, required: true }],
      warlord: true,
    })
  })

  it('counts only a taken Warlord as one', () => {
    expect(hasWarlordToggle([{ name: 'Retinue', selected: true }])).toBe(false)
  })

  it('offers no Warlord the data hides', () => {
    expect(unitToggles('trooper', defaultSelection('trooper', index)!, index)).toEqual([])
  })

  it('reads no choices or toggles from an entry the book does not hold', () => {
    expect([unitChoices('missing', { id: 'missing' }, index), unitToggles('missing', { id: 'missing' }, index)]).toEqual([[], []])
  })
})

describe('unitChoices', () => {
  it("offers a model's loose upgrades but not its Warlord, fixed or uncapped gear, naming the model a required range sets apart", () => {
    expect(choicesOf('captain')).toEqual([
      choice('hero/tokens', 'tokens', [option('tokens', 2)], { room: 2, ...owner('hero') }),
      choice('hero/halo', 'halo', [option('halo', 3, { count: 1, min: 1 })], {
        chosen: 'halo',
        optional: false,
        room: 3,
        ...owner('hero'),
      }),
    ])
  })

  it('lets a vehicle take uncapped extras together, but only one mount from a group a capped group holds', () => {
    const pintle = (id: string) => option(id, 1, { name: `This model can be equipped with 1 ${id}.` })
    expect(choicesOf('tank')).toEqual([
      choice('extras', 'Extras', [option('missile', 1), option('bolter', 1)], { room: 2 }),
      choice('turret/mounts', 'Mounts', [option('cannon', 1), option('laser', 1)]),
      // Options that each add one piece of wargear stay independent wherever they sit.
      choice('turret/pintles', 'Pintles', [pintle('flamer'), pintle('stubber')], { room: 2 }),
    ])
  })

  it("draws each kind of model's choices in a squad, with the specialist that takes a squadmate's place", () => {
    expect(choicesOf('squad')).toEqual([
      choice('sergeant/kit', 'Kit', [option('knife', 2), option('grenade', 2)], { room: 2, multiplePerModel: true, ...owner('sergeant') }),
      choice('gunner', 'gunner', [option('gunner', 1, { profile: null })]),
      choice('gunner/weapon', 'Weapon', [option('plasma', 1), option('melta', 1)], {
        optional: false,
        least: 1,
        carried: true,
        ...owner('gunner'),
      }),
      // The squad may not mix rifles and carbines, so it answers the gun once for every marine.
      choice('marine/gun', 'Gun', [option('rifle', 4, { count: 4, default: true }), option('carbine', 4)], {
        chosen: 'rifle',
        optional: false,
        room: 4,
        least: 4,
        uniform: true,
        carried: true,
        ...owner('marine'),
      }),
    ])
  })

  it('marks a size whose options each bring their own models as setting the squad size', () => {
    expect(choicesOf('pack')).toEqual([
      choice('size', 'Pack size', [option('five', 1, { count: 1 }), option('ten', 1)], {
        chosen: 'five',
        optional: false,
        least: 1,
        bundlesModels: true,
      }),
    ])
  })

  it('lets specialists nested in the group a unit is sized by replace the models above its minimum', () => {
    expect(choicesOf('berserks')).toEqual([
      choice('bodies/alternates', 'Alternates', [option('axeman', 1, { profile: null }), option('flail', 2, { profile: null })], {
        room: 2,
      }),
    ])
  })
})
