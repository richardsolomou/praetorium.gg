import { describe, expect, it } from 'vitest'
import { buildIndex, type Catalogue, type CatalogueFile, type SelectionEntry } from './catalogue'
import { evaluate } from './evaluate'
import { defaultSelection, withChoice } from './expand'
import { buildUnit, fieldsSavedChoice, resolveUnitChoice } from './roster'
import { unitChoices } from './unitChoices'
import { modelKindsOf } from './modelKinds'
import { withUnitSpread } from './unitSpread'
import { countAt } from './selection'
import { modelCountOf, sizeOf } from './unitSize'
import { wargearOf } from './wargear'

const PTS = 'cost-pts'
const system: CatalogueFile = { gameSystem: { id: 'gs', name: 'Test', costTypes: [{ id: PTS, name: 'pts' }] } }

const indexOf = (catalogue: Partial<Catalogue>) =>
  buildIndex([system, { catalogue: { id: 'cat', name: 'Test catalogue', ...catalogue } }], 'test-revision')

const mandatory = (id: string) => [{ id, type: 'min' as const, value: 1, field: 'selections', scope: 'parent' }]

const points = (value: number) => [{ name: 'pts', typeId: PTS, value }]

describe('squads bundled into their weapon options', () => {
  const dishonouredLimit = (id: string) => ({
    field: id,
    type: 'set' as const,
    value: 2,
    conditionGroups: [
      {
        type: 'or' as const,
        conditions: ['seventeen', 'two-fifteen', 'one-sixteen'].map((childId) => ({
          childId,
          field: 'selections',
          scope: 'pack',
          type: 'equalTo' as const,
          value: 1,
          includeChildSelections: true,
          shared: true,
        })),
      },
    ],
  })
  const bodies = (owner: string, id: string, name: string, count: number): SelectionEntry => ({
    id: `${owner}-${id}`,
    name,
    type: 'model',
    constraints: [
      { id: `${owner}-${id}-min`, type: 'min', value: count, field: 'selections', scope: 'parent' },
      { id: `${owner}-${id}-max`, type: 'max', value: count, field: 'selections', scope: 'parent' },
    ],
  })
  const index = indexOf({
    sharedSelectionEntries: [
      {
        id: 'pack',
        name: 'Pack',
        type: 'unit',
        selectionEntries: [bodies('pack', 'leader', 'Leader', 1)],
        selectionEntryGroups: [
          {
            id: 'bundles',
            name: 'Pack',
            defaultSelectionEntryId: 'eight',
            constraints: [...mandatory('bundles-min'), { id: 'bundles-max', type: 'max', value: 1, field: 'selections', scope: 'parent' }],
            selectionEntries: [
              { id: 'eight', name: '8 blades', type: 'upgrade', selectionEntries: [bodies('eight', 'blade', 'Blade', 8)] },
              {
                id: 'two-fifteen',
                name: '2 maulers, 15 blades',
                type: 'upgrade',
                selectionEntries: [bodies('two-fifteen', 'mauler', 'Mauler', 2), bodies('two-fifteen', 'blade', 'Blade', 15)],
              },
              { id: 'seventeen', name: '17 blades', type: 'upgrade', selectionEntries: [bodies('seventeen', 'blade', 'Blade', 17)] },
              {
                id: 'one-seven',
                name: '1 mauler, 7 blades',
                type: 'upgrade',
                selectionEntries: [bodies('one-seven', 'mauler', 'Mauler', 1), bodies('one-seven', 'blade', 'Blade', 7)],
              },
              {
                id: 'one-sixteen',
                name: '1 mauler, 16 blades',
                type: 'upgrade',
                selectionEntries: [bodies('one-sixteen', 'mauler', 'Mauler', 1), bodies('one-sixteen', 'blade', 'Blade', 16)],
              },
            ],
          },
          {
            id: 'brutes',
            name: 'Brutes',
            defaultSelectionEntryId: 'paired',
            constraints: [
              { id: 'brutes-min', type: 'min', value: 1, field: 'selections', scope: 'parent' },
              { id: 'brutes-max', type: 'max', value: 1, field: 'selections', scope: 'parent' },
            ],
            modifiers: [dishonouredLimit('brutes-min'), dishonouredLimit('brutes-max')],
            selectionEntries: [
              {
                id: 'paired',
                name: 'Brute w/ paired',
                type: 'model',
                constraints: [{ id: 'paired-max', type: 'max', value: 2, field: 'selections', scope: 'parent' }],
              },
              {
                id: 'smasher',
                name: 'Brute w/ smasher',
                type: 'model',
                constraints: [{ id: 'smasher-max', type: 'max', value: 2, field: 'selections', scope: 'parent' }],
              },
            ],
          },
        ],
      },
    ],
  })
  const held = (built: ReturnType<typeof buildUnit>, key: string) =>
    Object.fromEntries(
      built!.choices.find((choice) => choice.key === key)!.options.flatMap((option) => (option.count ? [[option.id, option.count]] : [])),
    )

  it('offers the sizes its bundles field', () => {
    expect(buildUnit('pack', index)?.size).toMatchObject({ models: 10, min: 10, max: 20, options: [10, 20] })
  })

  it('takes the plain bundle when asked for a larger size', () => {
    expect(held(buildUnit('pack', index, 20), 'bundles')).toEqual({ seventeen: 1 })
  })

  it('fields the models the larger bundle requires', () => {
    expect(modelCountOf(buildUnit('pack', index, 20)!.selection, index)).toBe(20)
  })

  it('leaves no limit broken at the larger size', () => {
    expect(evaluate([buildUnit('pack', index, 20)!.selection], index).errors).toEqual([])
  })

  it('lets a picked bundle set the size over a count saved beside it', () => {
    expect(buildUnit('pack', index, 10, { bundles: 'two-fifteen' })?.size.models).toBe(20)
  })

  it('trims a saved split the smaller size cannot hold', () => {
    const built = buildUnit('pack', index, 10, undefined, { spreads: { brutes: { paired: 1, smasher: 1 } } })
    expect(modelCountOf(built!.selection, index)).toBe(10)
  })

  it('still offers every weapon bundle as a choice', () => {
    expect(buildUnit('pack', index)?.choices.find((choice) => choice.key === 'bundles')?.options).toHaveLength(5)
  })

  it('names the bundle closest to the held weapons at each size', () => {
    const built = buildUnit('pack', index, undefined, { bundles: 'one-seven' })
    expect(built?.choices.find((choice) => choice.key === 'bundles')?.bundleBySize).toEqual({ 10: 'one-seven', 20: 'one-sixteen' })
  })

  it('names the nearest bundle a smaller size can hold', () => {
    const built = buildUnit('pack', index, undefined, { bundles: 'two-fifteen' })
    expect(built?.choices.find((choice) => choice.key === 'bundles')?.bundleBySize).toEqual({ 10: 'one-seven', 20: 'two-fifteen' })
  })
})

describe('fixed squad sizes', () => {
  const armedSquad = (sizes: number[], bodies = (_count: number) => 'Bodies') =>
    indexOf({
      sharedSelectionEntries: [
        {
          id: 'squad',
          name: 'Squad',
          type: 'unit',
          selectionEntryGroups: [
            {
              id: 'composition',
              name: 'Unit Composition',
              defaultSelectionEntryId: `size-${sizes[0]}`,
              constraints: [
                ...mandatory('composition-min'),
                { id: 'composition-max', type: 'max', value: 1, field: 'selections', scope: 'parent' },
              ],
              selectionEntries: sizes.map((count) => ({
                id: `size-${count}`,
                name: `${count} models`,
                type: 'upgrade',
                costs: points(count * 90),
                selectionEntries: [
                  {
                    id: `bodies-${count}`,
                    name: bodies(count),
                    type: 'model',
                    collective: true,
                    constraints: [
                      { id: `bodies-${count}-min`, type: 'min', value: count, field: 'selections', scope: 'parent' },
                      { id: `bodies-${count}-max`, type: 'max', value: count, field: 'selections', scope: 'parent' },
                    ],
                    selectionEntryGroups: [
                      {
                        id: `weapons-${count}`,
                        name: 'Weapons',
                        defaultSelectionEntryId: `spear-${count}`,
                        constraints: [
                          ...mandatory(`weapons-${count}-min`),
                          { id: `weapons-${count}-max`, type: 'max', value: 1, field: 'selections', scope: 'parent' },
                        ],
                        selectionEntries: ['spear', 'axe'].map((name) => ({
                          id: `${name}-${count}`,
                          name,
                          type: 'upgrade',
                          collective: true,
                        })),
                      },
                    ],
                  },
                ],
              })),
            },
          ],
        },
      ],
    })

  it.each([
    [2, 3],
    [4, 10],
  ])('preserves saved weapons when growing a fixed composition from %i to %i', (small, large) => {
    const index = armedSquad([small, large])
    const saved = JSON.parse(
      JSON.stringify({
        models: large,
        choices: { composition: `size-${small}` },
        spreads: { [`composition/size-${small}/bodies-${small}/weapons-${small}`]: { [`spear-${small}`]: 0, [`axe-${small}`]: small } },
      }),
    )
    const built = buildUnit('squad', index, saved.models, saved.choices, { spreads: saved.spreads })!
    expect({
      models: modelCountOf(built.selection, index),
      result: evaluate([built.selection], index),
      axes: built.choices.find((choice) => choice.name === 'Weapons')?.options.find((option) => option.name === 'axe')?.count,
    }).toMatchObject({ models: large, result: { points: large * 90, errors: [] }, axes: large })
  })

  it('carries saved weapons through a container named for its composition size', () => {
    const index = armedSquad([2, 3], (count) => `${count} Bodies`)
    const saved = 'composition/size-2/bodies-2/weapons-2'
    const built = buildUnit('squad', index, 3, undefined, { spreads: { [saved]: { 'spear-2': 0, 'axe-2': 2 } } })!
    expect({
      resolved: resolveUnitChoice(built.selection, saved, 'axe-2', index),
      axes: built.choices.find((choice) => choice.name === 'Weapons')?.options.find((option) => option.name === 'axe')?.count,
    }).toEqual({ resolved: { key: 'composition/size-3/bodies-3/weapons-3', optionId: 'axe-3' }, axes: 3 })
  })

  it('leaves behind a saved group of the old composition that nothing of the new one matches', () => {
    // As a 10-model Cadian squad's "9 Shock Troopers" group has no match among the 20-model squad's (#2574).
    const index = armedSquad([2, 3], (count) => `${count} Bodies`)
    const saved = 'composition/size-2/bodies-2'
    expect(buildUnit('squad', index, 3, undefined, { spreads: { [saved]: { 'weapons-2': 1 } } })!.left).toEqual([saved])
  })

  it('shrinks a saved split loadout and allows its weapons to change again', () => {
    const index = armedSquad([2, 3])
    const shrunk = buildUnit('squad', index, 2, undefined, {
      spreads: {
        'composition/size-3/bodies-3/weapons-3': { 'spear-3': 1, 'axe-3': 2 },
      },
    })!
    expect(evaluate([shrunk.selection], index)).toMatchObject({ points: 180, errors: [] })
    const weapons = shrunk.choices.find((choice) => choice.name === 'Weapons')!
    const changed = buildUnit('squad', index, 2, undefined, { spreads: { [weapons.key]: { 'spear-2': 1, 'axe-2': 1 } } })!
    expect({
      models: modelCountOf(changed.selection, index),
      errors: evaluate([changed.selection], index).errors,
      axes: changed.choices.find((choice) => choice.name === 'Weapons')?.options.find((option) => option.name === 'axe')?.count,
    }).toEqual({ models: 2, errors: [], axes: 1 })
  })

  it.each(['spear', 'axe'])('shrinks a fixed composition equipped entirely with %s', (weapon) => {
    const index = armedSquad([2, 3])
    const built = buildUnit('squad', index, 2, undefined, {
      spreads: { 'composition/size-3/bodies-3/weapons-3': { [`${weapon}-3`]: 3 } },
    })!
    expect({
      result: evaluate([built.selection], index),
      equipped: built.choices.find((choice) => choice.name === 'Weapons')?.options.find((option) => option.name === weapon)?.count,
    }).toMatchObject({ result: { points: 180, errors: [] }, equipped: 2 })
  })

  it('does not resurrect an inactive composition through its saved weapon counts', () => {
    const index = armedSquad([2, 3])
    const built = buildUnit('squad', index, 3, undefined, {
      spreads: { 'composition/size-2/bodies-2/weapons-2': { 'spear-2': 0, 'axe-2': 2 } },
    })!
    expect(evaluate([built.selection], index)).toMatchObject({ points: 270, errors: [] })
  })

  it('keeps a new weapon edit ahead of the previous composition’s saved loadout', () => {
    const index = armedSquad([2, 3])
    const built = buildUnit('squad', index, 3, undefined, {
      spreads: {
        'composition/size-3/bodies-3/weapons-3': { 'spear-3': 2, 'axe-3': 1 },
        'composition/size-2/bodies-2/weapons-2': { 'spear-2': 0, 'axe-2': 2 },
      },
    })!
    expect(built.choices.find((choice) => choice.name === 'Weapons')?.options.map(({ name, count }) => ({ name, count }))).toEqual([
      { name: 'spear', count: 2 },
      { name: 'axe', count: 1 },
    ])
    // The per-choice map's reader skips what the build leaves behind, or it would read the old axes too (#2574).
    expect(built.left).toEqual(['composition/size-2/bodies-2/weapons-2'])
  })

  it('carries a saved either-or weapon choice into the requested composition', () => {
    const index = armedSquad([2, 3])
    const built = buildUnit('squad', index, 3, { 'composition/size-2/bodies-2/weapons-2': 'axe-2' })!
    expect(built.choices.find((choice) => choice.name === 'Weapons')?.options.find((option) => option.name === 'axe')?.count).toBe(3)
  })

  it('keeps the new composition’s default when an old weapon name is ambiguous', () => {
    const index = armedSquad([2, 3])
    const group = index.definitions.get('weapons-3')!
    if ('selectionEntries' in group) group.selectionEntries!.push({ id: 'other-axe', name: 'axe', type: 'upgrade', collective: true })
    const built = buildUnit('squad', index, 3, undefined, {
      spreads: { 'composition/size-2/bodies-2/weapons-2': { 'spear-2': 0, 'axe-2': 2 } },
    })!
    expect(evaluate([built.selection], index)).toMatchObject({ points: 270, errors: [] })
  })

  const squadNaming = (group: string) =>
    indexOf({
      sharedSelectionEntries: [
        {
          id: 'squad',
          name: 'Squad',
          type: 'unit',
          selectionEntryGroups: [
            {
              id: 'composition',
              name: group,
              defaultSelectionEntryId: 'ten-models',
              constraints: [
                { id: 'composition-min', type: 'min', value: 1, field: 'selections', scope: 'parent' },
                { id: 'composition-max', type: 'max', value: 1, field: 'selections', scope: 'parent' },
              ],
              selectionEntries: [
                {
                  id: 'ten-models',
                  name: '10 models',
                  type: 'upgrade',
                  selectionEntries: [
                    {
                      id: 'ten-bodies',
                      name: 'Bodies',
                      type: 'model',
                      constraints: [{ id: 'ten-min', type: 'min', value: 10, field: 'selections', scope: 'parent' }],
                    },
                  ],
                },
                {
                  id: 'twenty-models',
                  name: '20 models',
                  type: 'upgrade',
                  selectionEntries: [
                    {
                      id: 'twenty-bodies',
                      name: 'Bodies',
                      type: 'model',
                      constraints: [{ id: 'twenty-min', type: 'min', value: 20, field: 'selections', scope: 'parent' }],
                    },
                  ],
                },
              ],
            },
          ],
        },
      ],
    })

  it('offers and preserves only the declared model counts', () => {
    const index = squadNaming('Unit Composition')
    expect(buildUnit('squad', index)?.size).toMatchObject({ models: 10, min: 10, max: 20, options: [10, 20] })
    expect(buildUnit('squad', index, 11)?.size.models).toBe(10)
    expect(buildUnit('squad', index, 19)?.size.models).toBe(20)
  })

  it('holds a count named after the unit rather than titled a composition to the same sizes', () => {
    expect(buildUnit('squad', squadNaming('Squad'), 11)?.size.models).toBe(10)
  })
})

/** An enhancement group: optional, one at most, and only inside its own faction. */
const keyworded = (): Partial<Catalogue> => ({
  sharedSelectionEntries: [
    {
      id: 'captain',
      name: 'Captain',
      type: 'model',
      categoryLinks: [{ id: 'cat-link', targetId: 'faction' }],
      selectionEntryGroups: [
        {
          id: 'enhancements',
          name: 'Enhancements',
          constraints: [{ id: 'enh-max', type: 'max', value: 1, field: 'selections', scope: 'parent' }],
          selectionEntries: [
            { id: 'relic', name: 'Relic', type: 'upgrade' },
            { id: 'banner', name: 'Banner', type: 'upgrade' },
          ],
        },
      ],
    },
    {
      id: 'warlord',
      name: 'Warlord',
      type: 'model',
      categoryLinks: [{ id: 'warlord-link', targetId: 'faction' }],
      selectionEntryGroups: [
        {
          id: 'enhancements-3',
          name: 'Enhancements',
          constraints: [{ id: 'enh-max-3', type: 'max', value: 1, field: 'selections', scope: 'parent' }],
          selectionEntries: [
            {
              id: 'relic-3',
              name: 'Relic',
              type: 'upgrade',
              // Hidden unless the bearer carries the faction keyword, asked of the parent
              // rather than of every ancestor: the book writes the gate both ways.
              modifiers: [
                {
                  type: 'set',
                  field: 'hidden',
                  value: true,
                  conditions: [{ type: 'notInstanceOf', value: 1, field: 'selections', scope: 'parent', childId: 'faction' }],
                },
              ],
            },
          ],
        },
      ],
    },
    {
      id: 'grunt',
      name: 'Grunt',
      type: 'model',
      selectionEntryGroups: [
        {
          id: 'enhancements-2',
          name: 'Enhancements',
          constraints: [{ id: 'enh-max-2', type: 'max', value: 1, field: 'selections', scope: 'parent' }],
          selectionEntries: [
            {
              id: 'relic-2',
              name: 'Relic',
              type: 'upgrade',
              // Hidden unless the holder carries the faction keyword.
              modifiers: [
                {
                  type: 'set',
                  field: 'hidden',
                  value: true,
                  conditions: [{ type: 'notInstanceOf', value: 1, field: 'selections', scope: 'ancestor', childId: 'faction' }],
                },
              ],
            },
            { id: 'banner-2', name: 'Banner', type: 'upgrade' },
          ],
        },
      ],
    },
  ],
})

describe('mixed model composition', () => {
  const index = indexOf({
    sharedSelectionEntries: [
      {
        id: 'squad',
        name: 'Squad',
        type: 'unit',
        selectionEntryGroups: [
          {
            id: 'models',
            name: 'Models',
            defaultSelectionEntryId: 'trooper',
            constraints: [
              { id: 'models-min', type: 'min', value: 3, field: 'selections', scope: 'parent' },
              { id: 'models-max', type: 'max', value: 6, field: 'selections', scope: 'parent' },
            ],
            selectionEntries: [
              {
                id: 'sergeant',
                name: 'Sergeant',
                type: 'model',
                constraints: [
                  ...mandatory('sergeant-min'),
                  { id: 'sergeant-max', type: 'max', value: 1, field: 'selections', scope: 'parent' },
                ],
              },
              {
                id: 'trooper',
                name: 'Trooper',
                type: 'model',
                constraints: [{ id: 'trooper-max', type: 'max', value: 5, field: 'selections', scope: 'parent' }],
              },
              {
                id: 'specialist',
                name: 'Specialist',
                type: 'model',
                constraints: [{ id: 'specialist-max', type: 'max', value: 1, field: 'selections', scope: 'parent' }],
              },
            ],
          },
        ],
      },
    ],
  })

  it('offers replacements without making the required model adjustable', () => {
    const built = buildUnit('squad', index)!
    const choice = built.choices.find((candidate) => candidate.name === 'Models')
    expect(choice?.room).toBe(2)
    expect(choice?.options.map(({ id, max }) => ({ id, max }))).toEqual([
      { id: 'trooper', max: 2 },
      { id: 'specialist', max: 1 },
    ])
  })
})

describe('a required model replaced by an optional specialist', () => {
  const index = indexOf({
    sharedSelectionEntries: [
      {
        id: 'squad',
        name: 'Squad',
        type: 'unit',
        selectionEntryGroups: [
          {
            id: 'models',
            name: 'Models',
            defaultSelectionEntryId: 'trooper',
            constraints: [
              { id: 'models-min', type: 'min', value: 5, field: 'selections', scope: 'parent' },
              { id: 'models-max', type: 'max', value: 10, field: 'selections', scope: 'parent' },
            ],
            selectionEntries: [
              {
                id: 'sergeant',
                name: 'Sergeant',
                type: 'model',
                constraints: [
                  ...mandatory('sergeant-min'),
                  { id: 'sergeant-max', type: 'max', value: 1, field: 'selections', scope: 'parent' },
                ],
              },
              {
                id: 'trooper',
                name: 'Trooper',
                type: 'model',
                constraints: [
                  { id: 'trooper-min', type: 'min', value: 4, field: 'selections', scope: 'parent' },
                  { id: 'trooper-max', type: 'max', value: 9, field: 'selections', scope: 'parent' },
                ],
                modifierGroups: [
                  {
                    modifiers: [
                      { type: 'decrement', value: 1, field: 'trooper-min' },
                      { type: 'decrement', value: 1, field: 'trooper-max' },
                    ],
                    repeats: [{ value: 1, field: 'selections', scope: 'parent', childId: 'specialist' }],
                  },
                ],
              },
              {
                id: 'specialist',
                name: 'Specialist',
                type: 'model',
                constraints: [{ id: 'specialist-max', type: 'max', value: 2, field: 'selections', scope: 'parent' }],
                modifiers: [
                  {
                    type: 'add',
                    value: 'Max 1 specialist per 5 models',
                    field: 'error',
                    conditionGroups: [
                      {
                        type: 'and',
                        conditions: [
                          {
                            type: 'lessThan',
                            value: 10,
                            field: 'selections',
                            scope: 'squad',
                            childId: 'model',
                            includeChildSelections: true,
                          },
                          {
                            type: 'greaterThan',
                            value: 1,
                            field: 'selections',
                            scope: 'squad',
                            childId: 'specialist',
                            includeChildSelections: true,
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
      },
    ],
  })

  it('offers one specialist in a five-model squad', () => {
    const choice = buildUnit('squad', index, 5)?.choices.find((candidate) => candidate.name === 'Models')
    expect(choice?.options.find((option) => option.id === 'specialist')?.max).toBe(1)
  })

  it('keeps the required models available in a five-model squad', () => {
    const choice = buildUnit('squad', index, 5)?.choices.find((candidate) => candidate.name === 'Models')
    expect(choice?.options.find((option) => option.id === 'trooper')?.max).toBe(4)
  })

  it('offers two specialists in a ten-model squad', () => {
    const choice = buildUnit('squad', index, 10)?.choices.find((candidate) => candidate.name === 'Models')
    expect(choice?.options.find((option) => option.id === 'specialist')?.max).toBe(2)
  })
})

describe('a specialist replacing a squadmate who holds a squad-wide weapon', () => {
  const index = indexOf({
    sharedSelectionEntries: [
      {
        id: 'squad',
        name: 'Squad',
        type: 'unit',
        selectionEntryGroups: [
          {
            id: 'models',
            name: 'Models',
            defaultSelectionEntryId: 'trooper',
            constraints: [
              { id: 'models-min', type: 'min', value: 5, field: 'selections', scope: 'parent' },
              { id: 'models-max', type: 'max', value: 10, field: 'selections', scope: 'parent' },
            ],
            selectionEntries: [
              {
                id: 'trooper',
                name: 'Trooper',
                type: 'model',
                constraints: [
                  { id: 'trooper-min', type: 'min', value: 3, field: 'selections', scope: 'parent' },
                  { id: 'trooper-max', type: 'max', value: 10, field: 'selections', scope: 'parent' },
                ],
                selectionEntryGroups: [
                  {
                    id: 'weapon',
                    name: 'Weapon',
                    defaultSelectionEntryId: 'axe',
                    constraints: [
                      { id: 'weapon-min', type: 'min', value: 1, field: 'selections', scope: 'parent' },
                      { id: 'weapon-max', type: 'max', value: 1, field: 'selections', scope: 'parent' },
                    ],
                    selectionEntries: [
                      { id: 'axe', name: 'Axe', type: 'upgrade', collective: true },
                      { id: 'maul', name: 'Maul', type: 'upgrade', collective: true },
                    ],
                  },
                ],
              },
              {
                id: 'specialist',
                name: 'Specialist',
                type: 'model',
                constraints: [{ id: 'specialist-max', type: 'max', value: 2, field: 'selections', scope: 'parent' }],
              },
            ],
          },
        ],
      },
    ],
  })

  it('takes the weapon away with the squadmate', () => {
    const built = buildUnit('squad', index, 5, undefined, { spreads: { models: { specialist: 1 } } })!
    expect(countAt(built.selection, ['models', 'trooper', 'weapon', 'axe'])).toBe(4)
  })
})

describe("a model's weapon that follows the squad's", () => {
  const mirrored = (id: string, squadOption: string) => ({
    id: `leader-${id}`,
    name: id,
    type: 'upgrade' as const,
    hidden: true,
    constraints: [
      { id: `leader-${id}-min`, type: 'min' as const, value: 0, field: 'selections', scope: 'parent' },
      { id: `leader-${id}-max`, type: 'max' as const, value: 0, field: 'selections', scope: 'parent' },
    ],
    modifierGroups: [
      {
        conditions: [
          {
            type: 'greaterThan' as const,
            value: 0,
            field: 'selections',
            scope: 'squad',
            childId: squadOption,
            includeChildSelections: true,
          },
        ],
        modifiers: [
          { type: 'set' as const, value: false, field: 'hidden' },
          { type: 'set' as const, value: 1, field: `leader-${id}-min` },
          { type: 'set' as const, value: 1, field: `leader-${id}-max` },
        ],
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
            id: 'leader',
            name: 'Leader',
            type: 'model',
            constraints: mandatory('leader-min'),
            selectionEntryGroups: [
              {
                id: 'leader-gun',
                name: 'Ranged weapon',
                constraints: mandatory('leader-gun-min'),
                selectionEntries: [mirrored('Plasma gun', 'plasma'), mirrored('Disintegrator', 'disintegrator')],
              },
              {
                id: 'crest',
                name: 'Crest',
                defaultSelectionEntryId: 'weavefield',
                constraints: [...mandatory('crest-min'), { id: 'crest-max', type: 'max', value: 1, field: 'selections', scope: 'parent' }],
                selectionEntries: [
                  { id: 'weavefield', name: 'Weavefield crest', type: 'upgrade' },
                  { id: 'teleport', name: 'Teleport crest', type: 'upgrade' },
                ],
              },
            ],
          },
          {
            id: 'trooper',
            name: 'Trooper',
            type: 'model',
            constraints: [{ id: 'trooper-min', type: 'min', value: 4, field: 'selections', scope: 'parent' }],
            selectionEntryGroups: [
              {
                id: 'gun',
                name: 'Squad ranged weapon',
                defaultSelectionEntryId: 'plasma',
                constraints: [
                  { id: 'gun-min', type: 'min', value: 1, field: 'selections', scope: 'parent' },
                  { id: 'gun-max', type: 'max', value: 1, field: 'selections', scope: 'parent' },
                ],
                selectionEntries: [
                  { id: 'plasma', name: 'Plasma gun', type: 'upgrade', collective: true },
                  { id: 'disintegrator', name: 'Disintegrator', type: 'upgrade', collective: true },
                ],
              },
            ],
          },
        ],
      },
    ],
  })

  it('arms the model with the weapon the squad took', () => {
    const built = buildUnit('squad', index, undefined, undefined, { spreads: { 'trooper/gun': { plasma: 0, disintegrator: 4 } } })!
    expect(countAt(built.selection, ['leader', 'leader-gun', 'leader-Disintegrator'])).toBe(1)
  })

  it("lists that weapon in the model's loadout", () => {
    const built = buildUnit('squad', index, undefined, undefined, { spreads: { 'trooper/gun': { plasma: 0, disintegrator: 4 } } })!
    const leader = modelKindsOf('squad', built.selection, index).find((kind) => kind.members.some((member) => member.id === 'leader'))
    expect(leader?.fixed.map((piece) => piece.name)).toContain('Disintegrator')
  })
})

describe('specialists in a separately led squad', () => {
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
            constraints: [
              ...mandatory('sergeant-min'),
              { id: 'sergeant-max', type: 'max', value: 1, field: 'selections', scope: 'parent' },
            ],
          },
        ],
        selectionEntryGroups: [
          {
            id: 'models',
            name: 'Models',
            defaultSelectionEntryId: 'trooper',
            constraints: [
              { id: 'models-min', type: 'min', value: 4, field: 'selections', scope: 'parent' },
              { id: 'models-max', type: 'max', value: 9, field: 'selections', scope: 'parent' },
            ],
            selectionEntries: [
              {
                id: 'trooper',
                name: 'Trooper',
                type: 'model',
                constraints: [{ id: 'trooper-max', type: 'max', value: 9, field: 'selections', scope: 'parent' }],
              },
              {
                id: 'specialist',
                name: 'Specialist',
                type: 'model',
                constraints: [{ id: 'specialist-max', type: 'max', value: 4, field: 'selections', scope: 'parent' }],
                modifiers: [
                  {
                    type: 'add',
                    value: 'Max 2 specialists per 5 models',
                    field: 'error',
                    conditionGroups: [
                      {
                        type: 'and',
                        conditions: [
                          {
                            type: 'lessThan',
                            value: 10,
                            field: 'selections',
                            scope: 'squad',
                            childId: 'model',
                            includeChildSelections: true,
                          },
                          {
                            type: 'greaterThan',
                            value: 2,
                            field: 'selections',
                            scope: 'squad',
                            childId: 'specialist',
                            includeChildSelections: true,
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
      },
    ],
  })

  it('divides only the models present rather than the largest possible squad', () => {
    expect(buildUnit('squad', index, 5)?.choices.find((choice) => choice.name === 'Models')?.room).toBe(4)
    expect(buildUnit('squad', index, 10)?.choices.find((choice) => choice.name === 'Models')?.room).toBe(9)
  })

  it('applies the specialist cap at the selected squad size', () => {
    const atFive = buildUnit('squad', index, 5)?.choices.find((choice) => choice.name === 'Models')
    const atTen = buildUnit('squad', index, 10)?.choices.find((choice) => choice.name === 'Models')
    expect(atFive?.options.find((option) => option.id === 'specialist')?.max).toBe(2)
    expect(atTen?.options.find((option) => option.id === 'specialist')?.max).toBe(4)
  })
})

describe('a specialist group whose capacity grows with squad size', () => {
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
            constraints: [
              ...mandatory('sergeant-min'),
              { id: 'sergeant-max', type: 'max', value: 1, field: 'selections', scope: 'parent' },
            ],
          },
        ],
        selectionEntryGroups: [
          {
            id: 'models',
            name: 'Models',
            defaultSelectionEntryId: 'trooper',
            constraints: [
              { id: 'models-min', type: 'min', value: 4, field: 'selections', scope: 'parent' },
              { id: 'models-max', type: 'max', value: 9, field: 'selections', scope: 'parent' },
            ],
            selectionEntries: [
              {
                id: 'trooper',
                name: 'Trooper',
                type: 'model',
                constraints: [{ id: 'trooper-max', type: 'max', value: 9, field: 'selections', scope: 'parent' }],
              },
            ],
            selectionEntryGroups: [
              {
                id: 'special-weapons',
                name: 'Special weapons',
                constraints: [{ id: 'special-max', type: 'max', value: 2, field: 'selections', scope: 'parent' }],
                modifiers: [
                  {
                    type: 'set',
                    field: 'special-max',
                    value: 4,
                    conditions: [
                      {
                        type: 'atLeast',
                        value: 10,
                        field: 'selections',
                        scope: 'unit',
                        childId: 'model',
                        includeChildSelections: true,
                      },
                    ],
                  },
                ],
                selectionEntries: [
                  {
                    id: 'meltagun',
                    name: 'Meltagun',
                    type: 'model',
                    constraints: [{ id: 'meltagun-max', type: 'max', value: 2, field: 'selections', scope: 'parent' }],
                  },
                  {
                    id: 'plasma-gun',
                    name: 'Plasma gun',
                    type: 'model',
                    constraints: [{ id: 'plasma-max', type: 'max', value: 2, field: 'selections', scope: 'parent' }],
                  },
                ],
              },
            ],
          },
        ],
      },
    ],
  })

  it('offers four special weapons to a ten-model squad', () => {
    const atFive = buildUnit('squad', index, 5)?.choices.find((choice) => choice.name === 'Special weapons')
    const atTen = buildUnit('squad', index, 10)?.choices.find((choice) => choice.name === 'Special weapons')
    const armed = buildUnit('squad', index, 10, undefined, {
      spreads: { 'models/special-weapons': { meltagun: 2, 'plasma-gun': 2 } },
    })

    expect(atFive?.room).toBe(2)
    expect(atTen?.room).toBe(4)
    expect(atTen?.options.map(({ max }) => max)).toEqual([2, 2])
    expect(armed?.choices.find((choice) => choice.name === 'Special weapons')?.options.map(({ count }) => count)).toEqual([2, 2])
    expect(evaluate(armed ? [armed.selection] : [], index).errors).toEqual([])
  })
})

describe('repeated specialist models', () => {
  const index = indexOf({
    sharedSelectionEntries: [
      {
        id: 'squad',
        name: 'Squad',
        type: 'unit',
        selectionEntryGroups: [
          {
            id: 'models',
            name: 'Models',
            defaultSelectionEntryId: 'veteran',
            constraints: [
              { id: 'models-min', type: 'min', value: 5, field: 'selections', scope: 'parent' },
              { id: 'models-max', type: 'max', value: 10, field: 'selections', scope: 'parent' },
            ],
            selectionEntries: [
              {
                id: 'veteran',
                name: 'Veteran',
                type: 'model',
                profiles: [{ id: 'veteran-profile', name: 'Trooper', typeName: 'Unit' }],
                constraints: [{ id: 'veteran-max', type: 'max', value: 9, field: 'selections', scope: 'parent' }],
                selectionEntries: [{ id: 'rifle', name: 'Rifle', type: 'upgrade', constraints: mandatory('rifle-min') }],
              },
              {
                id: 'sergeant',
                name: 'Sergeant',
                type: 'model',
                profiles: [{ id: 'sergeant-profile', name: 'Sergeant', typeName: 'Unit' }],
                constraints: [
                  ...mandatory('sergeant-min'),
                  { id: 'sergeant-max', type: 'max', value: 1, field: 'selections', scope: 'parent' },
                ],
              },
              {
                id: 'gunner',
                name: 'Gunner',
                type: 'model',
                profiles: [{ id: 'gunner-profile', name: 'Trooper', typeName: 'Unit' }],
                constraints: [{ id: 'gunner-max', type: 'max', value: 1, field: 'selections', scope: 'parent' }],
                modifiers: [
                  {
                    type: 'increment',
                    value: 1,
                    field: 'gunner-max',
                    conditions: [{ type: 'equalTo', value: 10, field: 'selections', scope: 'squad', childId: 'models' }],
                  },
                ],
                selectionEntryGroups: [
                  {
                    id: 'heavy-weapon',
                    name: 'Heavy weapon',
                    constraints: [
                      { id: 'weapon-min', type: 'min', value: 1, field: 'selections', scope: 'parent' },
                      { id: 'weapon-max', type: 'max', value: 1, field: 'selections', scope: 'parent' },
                    ],
                    selectionEntries: [
                      { id: 'heavy-bolter', name: 'Heavy bolter', type: 'upgrade' },
                      { id: 'pyrecannon', name: 'Pyrecannon', type: 'upgrade' },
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
  const key = 'models/gunner/heavy-weapon'

  it('raises the nested choice capacity with its carrier model limit', () => {
    expect(buildUnit('squad', index, 5)?.choices.find((choice) => choice.key === key)?.room).toBe(1)
    expect(buildUnit('squad', index, 10)?.choices.find((choice) => choice.key === key)?.room).toBe(2)
  })

  it('can split repeated specialists between their nested choices', () => {
    const built = buildUnit('squad', index, 10, undefined, {
      spreads: { [key]: { 'heavy-bolter': 1, pyrecannon: 1 } },
    })!
    expect(modelCountOf(built.selection, index)).toBe(10)
    expect(wargearOf(built.selection, index)).toEqual([
      { name: 'Rifle', count: 7 },
      { name: 'Heavy bolter', count: 1 },
      { name: 'Pyrecannon', count: 1 },
    ])
  })

  it('round-trips two specialists with the same nested choice', () => {
    const built = buildUnit('squad', index, 10, undefined, {
      spreads: { [key]: { 'heavy-bolter': 2, pyrecannon: 0 } },
    })!
    const choice = built.choices.find((candidate) => candidate.key === key)
    expect(choice?.options.find((option) => option.id === 'heavy-bolter')?.count).toBe(2)
    expect(wargearOf(built.selection, index)).toContainEqual({ name: 'Heavy bolter', count: 2 })
  })

  it('counts specialists split across two nested choices as one kind of model', () => {
    const built = buildUnit('squad', index, 10, undefined, {
      spreads: { [key]: { 'heavy-bolter': 1, pyrecannon: 1 } },
    })!
    const choice = built.choices.find((candidate) => candidate.key === 'models')
    expect(choice?.options.find((option) => option.id === 'gunner')?.count).toBe(2)
  })

  it('sends a disarmed specialist back to the squad it came from', () => {
    const built = buildUnit('squad', index, 10, undefined, {
      spreads: { models: { gunner: 1 }, [key]: { 'heavy-bolter': 0, pyrecannon: 0 } },
    })!
    expect(modelCountOf(built.selection, index)).toBe(10)
    expect(wargearOf(built.selection, index)).toEqual([{ name: 'Rifle', count: 9 }])
    expect(built.choices.find((choice) => choice.key === 'models')?.options.find((option) => option.id === 'gunner')?.count).toBe(0)
  })

  it('names the model a nested choice belongs to, and leaves the squad-wide choice without one', () => {
    const built = buildUnit('squad', index, 10)!
    expect(built.choices.find((choice) => choice.key === key)?.owner?.name).toBe('Gunner')
    expect(built.choices.find((choice) => choice.key === 'models')?.owner).toBeNull()
  })

  /**
   * Arming a model the squad did not have yet costs it a body. Both halves of that
   * were wrong: the squad grew past its size, and the model it grew past was the
   * sergeant the data insists on.
   */
  it('takes the body for a new specialist from a squadmate, not from the required model', () => {
    const armed = buildUnit('squad', index, 10, undefined, {
      spreads: { models: { veteran: 9 }, [key]: { 'heavy-bolter': 1 } },
    })!
    const models = armed.choices.find((choice) => choice.key === 'models')
    expect(models?.options.map((option) => `${option.id}=${option.count}`)).toEqual(['veteran=8', 'gunner=1'])
    expect(modelCountOf(armed.selection, index)).toBe(10)
    expect(wargearOf(armed.selection, index)).toContainEqual({ name: 'Heavy bolter', count: 1 })
  })

  /**
   * A squad and one of its models can both have an opinion about that model. The
   * squad's is the wider one and settles first, so what the model was handed is not
   * put down again — and the answer no longer depends on which of the two the saved
   * list happens to name first.
   */
  it('lets a model keep the weapon it was given when the squad also names that model', () => {
    const spreads = { [key]: { 'heavy-bolter': 1 }, models: { veteran: 9, gunner: 0 } }
    const armed = buildUnit('squad', index, 10, undefined, { spreads })!
    const reversed = buildUnit('squad', index, 10, undefined, {
      spreads: Object.fromEntries(Object.entries(spreads).toReversed()),
    })!
    for (const built of [armed, reversed]) {
      expect(built.choices.find((choice) => choice.key === key)?.options.find((option) => option.id === 'heavy-bolter')?.count).toBe(1)
      expect(modelCountOf(built.selection, index)).toBe(10)
    }
  })

  /**
   * A count the squad keeps for a model that arms itself is a leftover opinion, and
   * spending a body on it starves whatever the player actually asked for — silently,
   * because the group is full either way.
   */
  it('ignores a squad-level count for a model whose own wargear decides how many there are', () => {
    const built = buildUnit('squad', index, 10, undefined, {
      spreads: { models: { veteran: 8, gunner: 1, sergeant: 1 }, [key]: { 'heavy-bolter': 0, pyrecannon: 0 } },
    })!
    const models = built.choices.find((choice) => choice.key === 'models')
    // No heavy weapon taken, so no gunner — and the body it was holding goes back
    // to the squad rather than being spent on a model carrying nothing.
    expect(models?.options.find((option) => option.id === 'gunner')?.count).toBe(0)
    expect(modelCountOf(built.selection, index)).toBe(10)
    expect(wargearOf(built.selection, index)).not.toContainEqual(expect.objectContaining({ name: 'Heavy bolter' }))
  })

  /**
   * The kinds of model a datasheet names, against the per-loadout entries the
   * catalogue splits each kind into: a gunner is a trooper holding a heavy weapon,
   * not a third kind of model standing beside the sergeant.
   */
  it('groups per-loadout model entries by the kind of model they are', () => {
    const built = buildUnit('squad', index, 10)!
    expect(built.choices.find((choice) => choice.key === key)?.owner?.profile).toBe('Trooper')
    expect(built.choices.find((choice) => choice.key === 'models')?.options.map((option) => option.profile)).toEqual(['Trooper', 'Trooper'])
  })

  it('keeps a new specialist model complete when its nested weapon adds it to the squad', () => {
    const specialistIndex = indexOf({
      sharedSelectionEntries: [
        {
          id: 'terminators',
          name: 'Terminators',
          type: 'unit',
          selectionEntryGroups: [
            {
              id: 'members',
              name: 'Members',
              defaultSelectionEntryId: 'terminator',
              constraints: [
                { id: 'members-min', type: 'min', value: 2, field: 'selections', scope: 'parent' },
                { id: 'members-max', type: 'max', value: 2, field: 'selections', scope: 'parent' },
              ],
              selectionEntries: [
                {
                  id: 'terminator',
                  name: 'Terminator',
                  type: 'model',
                  selectionEntries: [{ id: 'bolter', name: 'Storm bolter', type: 'upgrade', constraints: mandatory('bolter-min') }],
                },
                {
                  id: 'heavy-terminator',
                  name: 'Terminator with heavy weapon',
                  type: 'model',
                  selectionEntries: [{ id: 'fist', name: 'Power fist', type: 'upgrade', constraints: mandatory('fist-min') }],
                  selectionEntryGroups: [
                    {
                      id: 'heavy-weapon',
                      name: 'Heavy weapon',
                      constraints: [
                        { id: 'heavy-min', type: 'min', value: 1, field: 'selections', scope: 'parent' },
                        { id: 'heavy-max', type: 'max', value: 1, field: 'selections', scope: 'parent' },
                      ],
                      selectionEntries: [{ id: 'launcher', name: 'Missile launcher', type: 'upgrade' }],
                    },
                  ],
                },
              ],
            },
          ],
        },
      ],
    })
    const built = buildUnit('terminators', specialistIndex, 2, undefined, {
      spreads: { 'members/heavy-terminator/heavy-weapon': { launcher: 1 } },
    })!
    const chosen = buildUnit('terminators', specialistIndex, undefined, {
      'members/heavy-terminator/heavy-weapon': 'launcher',
    })!
    const spread = withUnitSpread(
      defaultSelection('terminators', specialistIndex)!,
      'members/heavy-terminator/heavy-weapon',
      { launcher: 1 },
      specialistIndex,
    )

    expect({ models: modelCountOf(built.selection, specialistIndex), wargear: wargearOf(built.selection, specialistIndex) }).toEqual({
      models: 2,
      wargear: [
        { name: 'Storm bolter', count: 1 },
        { name: 'Power fist', count: 1 },
        { name: 'Missile launcher', count: 1 },
      ],
    })
    expect(modelCountOf(spread, specialistIndex)).toBe(2)
    expect({ models: modelCountOf(chosen.selection, specialistIndex), wargear: wargearOf(chosen.selection, specialistIndex) }).toEqual({
      models: 2,
      wargear: [
        { name: 'Storm bolter', count: 1 },
        { name: 'Power fist', count: 1 },
        { name: 'Missile launcher', count: 1 },
      ],
    })
  })
})

describe('choices nested inside a selected loadout', () => {
  const index = indexOf({
    sharedSelectionEntries: [
      {
        id: 'captain',
        name: 'Captain',
        type: 'model',
        selectionEntryGroups: [
          {
            id: 'wargear',
            name: 'Wargear',
            defaultSelectionEntryId: 'standard-loadout',
            constraints: [
              { id: 'wargear-min', type: 'min', value: 1, field: 'selections', scope: 'parent' },
              { id: 'wargear-max', type: 'max', value: 1, field: 'selections', scope: 'parent' },
            ],
            selectionEntries: [
              {
                id: 'standard-loadout',
                name: 'Bolt pistol, master-crafted bolter, melee weapon',
                type: 'upgrade',
                selectionEntryGroups: [
                  {
                    id: 'melee-weapon',
                    name: 'Melee weapon',
                    defaultSelectionEntryId: 'close-combat-weapon',
                    constraints: [
                      { id: 'melee-min', type: 'min', value: 1, field: 'selections', scope: 'parent' },
                      { id: 'melee-max', type: 'max', value: 1, field: 'selections', scope: 'parent' },
                    ],
                    selectionEntries: [
                      { id: 'close-combat-weapon', name: 'Close combat weapon', type: 'upgrade' },
                      { id: 'power-fist', name: 'Power fist', type: 'upgrade' },
                    ],
                  },
                ],
              },
              { id: 'shield-loadout', name: 'Relic shield', type: 'upgrade' },
            ],
          },
        ],
      },
    ],
  })

  it('offers the choices inside the selected loadout only', () => {
    expect(buildUnit('captain', index)?.choices.map(({ key, options }) => [key, options.map(({ name }) => name)])).toEqual([
      ['wargear', ['Bolt pistol, master-crafted bolter, melee weapon', 'Relic shield']],
      ['wargear/standard-loadout/melee-weapon', ['Close combat weapon', 'Power fist']],
    ])
  })

  it.each([
    ['parent first', { wargear: 'standard-loadout', 'wargear/standard-loadout/melee-weapon': 'power-fist' }],
    ['child first', { 'wargear/standard-loadout/melee-weapon': 'power-fist', wargear: 'standard-loadout' }],
  ])('applies nested choices with the %s', (_, choices) => {
    expect(wargearOf(buildUnit('captain', index, undefined, choices)!.selection, index)).toEqual([{ name: 'Power fist', count: 1 }])
  })

  it('ignores a nested choice when its parent loadout is not selected', () => {
    const built = buildUnit('captain', index, undefined, {
      wargear: 'shield-loadout',
      'wargear/standard-loadout/melee-weapon': 'power-fist',
    })!

    expect({ wargear: wargearOf(built.selection, index), errors: evaluate([built.selection], index).errors }).toEqual({
      wargear: [{ name: 'Relic shield', count: 1 }],
      errors: [],
    })
  })

  it('fills a required nested choice that becomes visible with its model', () => {
    const visibleWithModel = {
      type: 'set' as const,
      field: 'hidden',
      value: true,
      conditions: [
        {
          type: 'lessThan' as const,
          value: 1,
          field: 'selections',
          scope: 'roster',
          childId: 'veteran',
          includeChildSelections: true,
        },
      ],
    }
    const conditional = indexOf({
      sharedSelectionEntries: [
        {
          id: 'squad',
          name: 'Squad',
          type: 'unit',
          selectionEntryGroups: [
            {
              id: 'composition',
              name: 'Unit composition',
              defaultSelectionEntryId: 'five-models',
              constraints: mandatory('composition-min'),
              selectionEntries: [
                {
                  id: 'five-models',
                  name: 'Five models',
                  type: 'upgrade',
                  selectionEntries: [
                    {
                      id: 'veteran',
                      name: 'Veteran',
                      type: 'model',
                      constraints: mandatory('veteran-min'),
                      selectionEntryGroups: [
                        {
                          id: 'weapon',
                          name: 'Weapon',
                          defaultSelectionEntryId: 'hammer',
                          constraints: [
                            { id: 'weapon-min', type: 'min', value: 1, field: 'selections', scope: 'parent' },
                            { id: 'weapon-max', type: 'max', value: 1, field: 'selections', scope: 'parent' },
                          ],
                          selectionEntries: [
                            { id: 'hammer', name: 'Heavy thunder hammer', type: 'upgrade', modifiers: [visibleWithModel] },
                            { id: 'shield', name: 'Shield', type: 'upgrade', modifiers: [visibleWithModel] },
                          ],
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

    expect(wargearOf(buildUnit('squad', conditional)!.selection, conditional)).toEqual([{ name: 'Heavy thunder hammer', count: 1 }])
  })
})

describe('optional wargear on repeated models', () => {
  const index = indexOf({
    sharedSelectionEntries: [
      {
        id: 'unit',
        name: 'Unit',
        type: 'unit',
        selectionEntries: [
          {
            id: 'model',
            name: 'Model',
            type: 'model',
            constraints: [
              { id: 'model-min', type: 'min', value: 3, field: 'selections', scope: 'parent' },
              { id: 'model-max', type: 'max', value: 6, field: 'selections', scope: 'parent' },
            ],
            selectionEntries: [
              {
                id: 'shield',
                name: 'Shieldvanes',
                type: 'upgrade',
                constraints: [{ id: 'shield-max', type: 'max', value: 1, field: 'selections', scope: 'parent' }],
              },
            ],
            selectionEntryGroups: [
              {
                id: 'wargear',
                name: 'Wargear',
                constraints: [{ id: 'wargear-max', type: 'max', value: 1, field: 'selections', scope: 'parent' }],
                selectionEntries: [
                  { id: 'loom', name: 'Shadowloom', type: 'upgrade' },
                  { id: 'scope', name: 'Nebuloscope', type: 'upgrade' },
                ],
              },
              {
                id: 'weapon',
                name: 'Weapon',
                defaultSelectionEntryId: 'blaster',
                constraints: [
                  { id: 'weapon-min', type: 'min', value: 1, field: 'selections', scope: 'parent' },
                  { id: 'weapon-max', type: 'max', value: 1, field: 'selections', scope: 'parent' },
                ],
                selectionEntries: [
                  { id: 'blaster', name: 'Blaster', type: 'upgrade' },
                  { id: 'beamer', name: 'Beamer', type: 'upgrade' },
                  { id: 'carbine', name: 'Carbine', type: 'upgrade' },
                ],
              },
            ],
          },
        ],
      },
    ],
  })

  it('offers one optional upgrade for each model', () => {
    expect(buildUnit('unit', index)?.choices).toContainEqual({
      key: 'model/shield',
      name: 'Shieldvanes',
      chosen: '',
      optional: true,
      carried: true,
      room: 3,
      uniform: false,
      options: [{ id: 'shield', name: 'Shieldvanes', points: 0, count: 0, min: 0, max: 3 }],
      owner: null,
    })
  })

  it('keeps a nested optional upgrade available when its parent holds the prerequisite', () => {
    const conditionalIndex = indexOf({
      sharedSelectionEntries: [
        {
          id: 'conditional-unit',
          name: 'Conditional Unit',
          type: 'unit',
          selectionEntries: [
            {
              id: 'conditional-model',
              name: 'Conditional Model',
              type: 'model',
              constraints: mandatory('model-min'),
              selectionEntries: [
                { id: 'gun', name: 'Gun', type: 'upgrade', constraints: mandatory('gun-min') },
                {
                  id: 'bonus',
                  name: 'Bonus',
                  type: 'upgrade',
                  constraints: [{ id: 'bonus-max', field: 'selections', scope: 'parent', type: 'max', value: 1 }],
                  modifiers: [
                    {
                      field: 'bonus-max',
                      type: 'set',
                      value: 0,
                      conditions: [{ childId: 'gun', field: 'selections', scope: 'parent', type: 'lessThan', value: 1 }],
                    },
                  ],
                },
              ],
            },
          ],
        },
      ],
    })

    expect(buildUnit('conditional-unit', conditionalIndex)?.choices.map((choice) => choice.name)).toContain('Bonus')
  })

  it('equips the upgrade on only the requested models', () => {
    const built = buildUnit('unit', index, 3, undefined, { spreads: { 'model/shield': { shield: 2 } } })!
    expect(wargearOf(built.selection, index)).toContainEqual({ name: 'Shieldvanes', count: 2 })
    expect(built.choices.find((choice) => choice.key === 'model/shield')?.options[0]?.count).toBe(2)
    expect(built.size.models).toBe(3)
  })

  it('keeps unequipped models when a repeated optional group changes', () => {
    const equipped = buildUnit('unit', index, 3, undefined, { spreads: { 'model/wargear': { loom: 1, scope: 0 } } })!
    expect(modelCountOf(equipped.selection, index)).toBe(3)

    const removed = buildUnit('unit', index, 3, undefined, { spreads: { 'model/wargear': { loom: 0, scope: 0 } } })!
    expect(modelCountOf(removed.selection, index)).toBe(3)
  })

  it('keeps the unit resizable after splitting an optional group', () => {
    const six = buildUnit('unit', index, 6, undefined, { spreads: { 'model/wargear': { loom: 2, scope: 0 } } })!
    expect(six.size).toMatchObject({ min: 3, max: 6, models: 6 })

    const five = buildUnit('unit', index, 5, undefined, { spreads: { 'model/wargear': { loom: 2, scope: 0 } } })!
    expect(five.size).toMatchObject({ min: 3, max: 6, models: 5 })
  })

  it('lets each model carry a different weapon', () => {
    const built = buildUnit('unit', index, 3, undefined, {
      spreads: {
        'model/weapon': { blaster: 1, beamer: 1, carbine: 1 },
        'model/shield': { shield: 2 },
      },
    })!
    expect(wargearOf(built.selection, index)).toEqual([
      { name: 'Blaster', count: 1 },
      { name: 'Shieldvanes', count: 2 },
      { name: 'Beamer', count: 1 },
      { name: 'Carbine', count: 1 },
    ])
  })

  it('keeps a repeated weapon split when the squad grows', () => {
    const built = buildUnit('unit', index, 5, undefined, {
      spreads: { 'model/weapon': { blaster: 3, beamer: 1, carbine: 1 } },
    })!

    expect(built.choices.find((choice) => choice.key === 'model/weapon')?.options.map((option) => option.count)).toEqual([3, 1, 1])
  })

  it('keeps one repeated choice while applying another', () => {
    const built = buildUnit('unit', index, 3, undefined, {
      spreads: {
        'model/weapon': { blaster: 0, beamer: 3, carbine: 0 },
        'model/wargear': { loom: 3, scope: 0 },
      },
    })!

    expect(wargearOf(built.selection, index)).toEqual([
      { name: 'Beamer', count: 3 },
      { name: 'Shadowloom', count: 3 },
    ])
  })
})

describe('independent wargear on repeated models', () => {
  const index = indexOf({
    sharedSelectionEntries: [
      {
        id: 'unit',
        name: 'Unit',
        type: 'unit',
        selectionEntries: [
          {
            id: 'model',
            name: 'Model',
            type: 'model',
            constraints: [
              { id: 'model-min', type: 'min', value: 1, field: 'selections', scope: 'parent' },
              { id: 'model-max', type: 'max', value: 2, field: 'selections', scope: 'parent' },
            ],
            selectionEntryGroups: [
              {
                id: 'systems',
                name: 'Systems',
                selectionEntries: [
                  {
                    id: 'claws',
                    name: 'Automaton claws',
                    type: 'upgrade',
                    constraints: [
                      { id: 'claws-min', type: 'min', value: 1, field: 'selections', scope: 'parent' },
                      { id: 'claws-max', type: 'max', value: 1, field: 'selections', scope: 'parent' },
                    ],
                  },
                  {
                    id: 'array',
                    name: 'Fabricator claw array',
                    type: 'upgrade',
                    constraints: [{ id: 'array-max', type: 'max', value: 1, field: 'selections', scope: 'parent' }],
                  },
                  {
                    id: 'beamers',
                    name: 'Two particle beamers',
                    type: 'upgrade',
                    constraints: [{ id: 'beamers-max', type: 'max', value: 1, field: 'selections', scope: 'parent' }],
                    selectionEntries: [
                      {
                        id: 'beamer',
                        name: 'Particle beamer',
                        type: 'upgrade',
                        constraints: [
                          { id: 'beamer-min', type: 'min', value: 2, field: 'selections', scope: 'parent' },
                          { id: 'beamer-max', type: 'max', value: 2, field: 'selections', scope: 'parent' },
                        ],
                      },
                    ],
                  },
                  {
                    id: 'prism',
                    name: 'Gloom prism',
                    type: 'upgrade',
                    constraints: [{ id: 'prism-max', type: 'max', value: 1, field: 'selections', scope: 'parent' }],
                  },
                ],
              },
            ],
          },
        ],
      },
    ],
  })
  const key = 'model/systems'

  it('keeps mandatory wargear when one optional system is equipped', () => {
    const built = buildUnit('unit', index, 1, undefined, { spreads: { [key]: { array: 1 } } })!
    expect({ models: built.size.models, wargear: wargearOf(built.selection, index) }).toEqual({
      models: 1,
      wargear: [
        { name: 'Automaton claws', count: 1 },
        { name: 'Fabricator claw array', count: 1 },
      ],
    })
  })

  it('equips independent systems on the same model', () => {
    const built = buildUnit('unit', index, 1, undefined, { spreads: { [key]: { array: 1, beamers: 1 } } })!
    expect({ size: built.size, wargear: wargearOf(built.selection, index) }).toEqual({
      size: { min: 1, max: 2, models: 1, path: ['model'] },
      wargear: [
        { name: 'Automaton claws', count: 1 },
        { name: 'Fabricator claw array', count: 1 },
        { name: 'Particle beamer', count: 2 },
      ],
    })
  })

  it('removes one independent system without disturbing the others', () => {
    const armed = buildUnit('unit', index, 1, undefined, { spreads: { [key]: { array: 1, beamers: 1 } } })!
    const removed = withUnitSpread(armed.selection, key, { array: 1, beamers: 0, prism: 0 }, index)
    expect({ models: modelCountOf(removed, index), wargear: wargearOf(removed, index) }).toEqual({
      models: 1,
      wargear: [
        { name: 'Automaton claws', count: 1 },
        { name: 'Fabricator claw array', count: 1 },
      ],
    })
  })

  it('recombines identical models after removing their independent systems', () => {
    const armed = buildUnit('unit', index, 2, undefined, { spreads: { [key]: { array: 1, beamers: 2 } } })!
    const removed = withUnitSpread(armed.selection, key, { array: 0, beamers: 0, prism: 0 }, index)
    expect(sizeOf(removed, index)).toEqual({ min: 1, max: 2, models: 2, path: ['model'] })
  })

  it('keeps two fully equipped models within the declared unit size', () => {
    const built = buildUnit('unit', index, 2, undefined, { spreads: { [key]: { array: 2, beamers: 2, prism: 2 } } })!
    expect({ size: built.size, wargear: wargearOf(built.selection, index), errors: evaluate([built.selection], index).errors }).toEqual({
      size: { min: 1, max: 2, models: 2, path: ['model'] },
      wargear: [
        { name: 'Automaton claws', count: 2 },
        { name: 'Fabricator claw array', count: 2 },
        { name: 'Particle beamer', count: 4 },
        { name: 'Gloom prism', count: 2 },
      ],
      errors: [],
    })
  })
})

describe('optional unit composition defaults', () => {
  const index = indexOf({
    sharedSelectionEntries: [
      {
        id: 'unit',
        name: 'Unit',
        type: 'unit',
        selectionEntryGroups: [
          {
            id: 'composition',
            name: 'Unit Composition',
            selectionEntryGroups: [
              {
                id: 'models',
                name: 'Models',
                selectionEntries: [
                  {
                    id: 'model',
                    name: 'Model',
                    type: 'model',
                    constraints: [
                      { id: 'model-min', type: 'min', value: 3, field: 'selections', scope: 'parent' },
                      { id: 'model-max', type: 'max', value: 6, field: 'selections', scope: 'parent' },
                    ],
                  },
                ],
              },
            ],
            selectionEntries: [
              {
                id: 'token',
                name: 'Token',
                type: 'upgrade',
                constraints: [{ id: 'token-max', type: 'max', value: 2, field: 'selections', scope: 'parent' }],
                modifiers: [
                  {
                    type: 'decrement',
                    value: 1,
                    field: 'token-max',
                    conditions: [
                      {
                        type: 'lessThan',
                        value: 6,
                        field: 'selections',
                        scope: 'unit',
                        childId: 'model',
                        includeChildSelections: true,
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

  it('includes the available ancillary and keeps it editable', () => {
    const built = buildUnit('unit', index)!
    expect(wargearOf(built.selection, index)).toContainEqual({ name: 'Token', count: 1 })
    expect(built.choices.find((choice) => choice.name === 'Unit Composition')?.options[0]?.count).toBe(1)
  })

  it('follows the ancillary allowance when the unit grows', () => {
    expect(wargearOf(buildUnit('unit', index, 6)!.selection, index)).toContainEqual({ name: 'Token', count: 2 })
  })

  it('preserves an explicit decline when the unit grows', () => {
    const built = buildUnit('unit', index, 6, undefined, { spreads: { composition: { token: 0 } } })!
    expect(wargearOf(built.selection, index)).not.toContainEqual({ name: 'Token', count: 2 })
    expect(built.choices.find((choice) => choice.name === 'Unit Composition')?.options[0]?.count).toBe(0)
  })
})

describe('options the data restricts by keyword', () => {
  const catalogue = keyworded

  it('offers an optional group as a choice nothing is taken in yet', () => {
    const index = indexOf(catalogue())
    const built = buildUnit('captain', index)!
    expect(built.choices.map((choice) => ({ name: choice.name, chosen: choice.chosen, optional: choice.optional }))).toEqual([
      { name: 'Enhancements', chosen: '', optional: true },
    ])
  })

  it('offers the sole eligible option in an optional group', () => {
    const index = indexOf(catalogue())
    const built = buildUnit('grunt', index)!
    expect(built.choices.map((choice) => ({ name: choice.name, options: choice.options.map((option) => option.name) }))).toEqual([
      { name: 'Enhancements', options: ['Banner'] },
    ])
  })

  it('offers an option gated on the bearer, which is what its parent means', () => {
    const index = indexOf(catalogue())
    const built = buildUnit('warlord', index)!
    expect(built.choices.map((choice) => ({ name: choice.name, options: choice.options.map((option) => option.name) }))).toEqual([
      { name: 'Enhancements', options: ['Relic'] },
    ])
  })

  it('takes an option and can put it back', () => {
    const index = indexOf(catalogue())
    const built = buildUnit('captain', index)!
    const [choice] = built.choices
    if (!choice) throw new Error('the captain should be offered an enhancement')
    const taken = withChoice(built.selection, choice.key, 'relic', index)
    expect(unitChoices('captain', taken, index)[0]?.chosen).toBe('relic')
  })

  it('declines an optional choice by emptying it', () => {
    const index = indexOf(catalogue())
    const built = buildUnit('captain', index)!
    const [choice] = built.choices
    if (!choice) throw new Error('the captain should be offered an enhancement')
    const taken = withChoice(built.selection, choice.key, 'relic', index)
    const declined = withChoice(taken, choice.key, '', index)
    expect(unitChoices('captain', declined, index)[0]?.chosen).toBe('')
  })
})

it('does not offer mandatory weapons as alternatives to each other', () => {
  const index = indexOf({
    sharedSelectionEntries: [
      {
        id: 'soldier',
        name: 'Soldier',
        type: 'unit',
        selectionEntryGroups: [
          {
            id: 'weapons',
            name: 'Weapons',
            selectionEntries: [
              {
                id: 'rifle',
                name: 'Rifle',
                type: 'upgrade',
                constraints: [{ id: 'rifle-min', type: 'min', value: 1, field: 'selections', scope: 'parent' }],
              },
              {
                id: 'combat-weapon',
                name: 'Close combat weapon',
                type: 'upgrade',
                constraints: [{ id: 'combat-min', type: 'min', value: 1, field: 'selections', scope: 'parent' }],
              },
            ],
          },
        ],
      },
    ],
  })
  const built = buildUnit('soldier', index)!

  expect(built.choices).toEqual([])
})

it('offers a third weapon when two copies are required and the group allows three', () => {
  const index = indexOf({
    sharedSelectionEntries: [
      {
        id: 'tank',
        name: 'Tank',
        type: 'model',
        selectionEntryGroups: [
          {
            id: 'pintle',
            name: 'Pintle Mount Option',
            constraints: [{ id: 'pintle-max', type: 'max', value: 3, field: 'selections', scope: 'parent' }],
            selectionEntries: [
              {
                id: 'melta',
                name: 'Multi-melta',
                type: 'upgrade',
                constraints: [
                  { id: 'melta-min', type: 'min', value: 2, field: 'selections', scope: 'parent' },
                  { id: 'melta-max', type: 'max', value: 3, field: 'selections', scope: 'parent' },
                ],
              },
              {
                id: 'stubber',
                name: 'Ironhail Heavy Stubber',
                type: 'upgrade',
                constraints: [{ id: 'stubber-max', type: 'max', value: 1, field: 'selections', scope: 'parent' }],
              },
            ],
          },
        ],
      },
    ],
  })
  const choice = buildUnit('tank', index)!.choices.find((candidate) => candidate.key === 'pintle')

  expect(choice?.options.map((option) => [option.name, option.count, option.min, option.max])).toEqual([
    ['Multi-melta', 2, 2, 3],
    ['Ironhail Heavy Stubber', 0, 0, 1],
  ])
})

it('lets a vehicle take several independently offered optional weapons', () => {
  const index = indexOf({
    sharedSelectionEntries: [
      {
        id: 'vehicle',
        name: 'Vehicle',
        type: 'model',
        selectionEntryGroups: [
          {
            id: 'wargear',
            name: 'Wargear Options',
            selectionEntries: [
              {
                id: 'missile',
                name: 'This model can be equipped with 1 Missile.',
                type: 'upgrade',
                constraints: [{ id: 'missile-max', type: 'max', value: 1, field: 'selections', scope: 'parent' }],
              },
              {
                id: 'bolter',
                name: 'This model can be equipped with 1 Bolter.',
                type: 'upgrade',
                constraints: [{ id: 'bolter-max', type: 'max', value: 1, field: 'selections', scope: 'parent' }],
              },
            ],
          },
        ],
      },
    ],
  })
  const built = buildUnit('vehicle', index, undefined, undefined, { spreads: { wargear: { missile: 1, bolter: 1 } } })!

  expect({
    room: built.choices[0]?.room,
    options: built.choices[0]?.options.map((option) => [option.name, option.count, option.max]),
    errors: evaluate([built.selection], index).errors,
  }).toEqual({
    room: 2,
    options: [
      ['This model can be equipped with 1 Missile.', 1, 1],
      ['This model can be equipped with 1 Bolter.', 1, 1],
    ],
    errors: [],
  })
})

describe('a choice the data closes behind another', () => {
  const index = indexOf({
    sharedSelectionEntries: [
      {
        id: 'champion',
        name: 'Champion',
        type: 'unit',
        selectionEntryGroups: [
          {
            id: 'ranged',
            name: 'Ranged Option',
            defaultSelectionEntryId: 'rifle',
            constraints: [
              { id: 'ranged-min', type: 'min', value: 1, field: 'selections', scope: 'parent' },
              { id: 'ranged-max', type: 'max', value: 1, field: 'selections', scope: 'parent' },
            ],
            selectionEntries: [
              { id: 'rifle', name: 'Rifle', type: 'upgrade' },
              { id: 'combi', name: 'Combi-weapon', type: 'upgrade' },
            ],
          },
          {
            id: 'melee',
            name: 'Melee Option',
            constraints: [{ id: 'melee-max', type: 'max', value: 1, field: 'selections', scope: 'parent' }],
            // A combi-weapon takes both hands, and the data says so by closing the
            // melee group rather than by naming what it rules out.
            modifiers: [
              {
                type: 'set',
                value: 0,
                field: 'melee-max',
                conditions: [{ type: 'atLeast', value: 1, field: 'selections', scope: 'champion', childId: 'combi' }],
              },
            ],
            selectionEntries: [
              { id: 'power-weapon', name: 'Power weapon', type: 'upgrade' },
              { id: 'chainsword', name: 'Chainsword', type: 'upgrade' },
            ],
          },
        ],
      },
    ],
  })

  it('holds both while the data allows both', () => {
    const built = buildUnit('champion', index, undefined, { ranged: 'rifle', melee: 'power-weapon' })!
    expect(wargearOf(built.selection, index)).toEqual([
      { name: 'Rifle', count: 1 },
      { name: 'Power weapon', count: 1 },
    ])
    expect(evaluate([built.selection], index).errors).toEqual([])
  })

  it('lets go of the closed choice rather than reporting it back', () => {
    const built = buildUnit('champion', index, undefined, { ranged: 'combi', melee: 'power-weapon' })!
    expect(wargearOf(built.selection, index)).toEqual([{ name: 'Combi-weapon', count: 1 }])
    expect(evaluate([built.selection], index).errors).toEqual([])
  })
})

describe('a wargear group holding only optional extras', () => {
  const extra = (id: string, name: string): SelectionEntry => ({
    id,
    name,
    type: 'upgrade',
    constraints: [{ id: `${id}-max`, type: 'max', value: 1, field: 'selections', scope: 'parent' }],
    modifiers: [
      {
        type: 'set',
        value: 0,
        field: `${id}-max`,
        conditions: [{ type: 'lessThan', value: 10, field: 'selections', scope: 'unit', childId: 'model', includeChildSelections: true }],
      },
    ],
  })
  const index = indexOf({
    sharedSelectionEntries: [
      {
        id: 'ratlings',
        name: 'Ratlings',
        type: 'unit',
        selectionEntryGroups: [
          {
            id: 'models',
            name: '5-10 Ratlings',
            selectionEntries: [
              {
                id: 'ratling',
                name: 'Ratling',
                type: 'model',
                constraints: [
                  { id: 'ratling-min', type: 'min', value: 5, field: 'selections', scope: 'parent' },
                  { id: 'ratling-max', type: 'max', value: 10, field: 'selections', scope: 'parent' },
                ],
              },
            ],
          },
          {
            id: 'wargear',
            name: 'Wargear Options',
            selectionEntries: [extra('battlemutt', 'Ratling Battlemutt'), extra('demolition', 'Demolition Gear')],
          },
        ],
      },
    ],
  })

  it('lets a full squad take every extra at once', () => {
    const choice = buildUnit('ratlings', index, 10)?.choices.find((candidate) => candidate.key === 'wargear')
    expect({ room: choice?.room, maximums: choice?.options.map((option) => option.max) }).toEqual({ room: 2, maximums: [1, 1] })
  })

  it('closes every extra the squad size rules out', () => {
    const choice = buildUnit('ratlings', index, 5)?.choices.find((candidate) => candidate.key === 'wargear')
    expect(choice?.options.map((option) => option.max)).toEqual([0, 0])
  })
})

describe('a wargear group holding both the fixed guns and the optional extras', () => {
  // How every tank in the game is written: the group carries no cap of its own, the
  // guns it always has sit in it with minimums, and the pintle mounts sit beside them
  // with a maximum of one each. Nothing competes, so a Land Raider may bolt on all of
  // them — reading the group as one shared slot offered none of them at all.
  const index = indexOf({
    sharedSelectionEntries: [
      {
        id: 'tank',
        name: 'Land Raider',
        type: 'unit',
        selectionEntryGroups: [
          {
            id: 'wargear',
            name: 'Wargear',
            selectionEntries: [
              {
                id: 'tracks',
                name: 'Armoured tracks',
                type: 'upgrade',
                constraints: [
                  { id: 'tracks-min', type: 'min', value: 1, field: 'selections', scope: 'parent' },
                  { id: 'tracks-max', type: 'max', value: 1, field: 'selections', scope: 'parent' },
                ],
              },
              {
                id: 'hunter-killer',
                name: 'Hunter-killer missile',
                type: 'upgrade',
                constraints: [{ id: 'hk-max', type: 'max', value: 1, field: 'selections', scope: 'parent' }],
              },
              {
                id: 'multi-melta',
                name: 'Multi-melta',
                type: 'upgrade',
                constraints: [{ id: 'mm-max', type: 'max', value: 1, field: 'selections', scope: 'parent' }],
              },
              {
                id: 'storm-bolter',
                name: 'Storm bolter',
                type: 'upgrade',
                constraints: [{ id: 'sb-max', type: 'max', value: 1, field: 'selections', scope: 'parent' }],
              },
            ],
          },
        ],
      },
    ],
  })

  it('offers every extra, each to its own maximum', () => {
    const [choice, ...rest] = buildUnit('tank', index)!.choices
    expect(rest).toEqual([])
    expect(choice?.room).toBe(3)
    expect(choice?.options.map((option) => [option.name, option.max])).toEqual([
      ['Hunter-killer missile', 1],
      ['Multi-melta', 1],
      ['Storm bolter', 1],
    ])
  })

  it('lets the tank carry all of them at once', () => {
    const built = buildUnit('tank', index, undefined, undefined, {
      spreads: { wargear: { 'hunter-killer': 1, 'multi-melta': 1, 'storm-bolter': 1 } },
    })!
    expect(wargearOf(built.selection, index)).toEqual([
      { name: 'Armoured tracks', count: 1 },
      { name: 'Hunter-killer missile', count: 1 },
      { name: 'Multi-melta', count: 1 },
      { name: 'Storm bolter', count: 1 },
    ])
    expect(evaluate([built.selection], index).errors).toEqual([])
  })

  it('ignores a saved choice once its option becomes required', () => {
    const built = buildUnit('tank', index, undefined, { wargear: 'tracks' })!

    expect({ wargear: wargearOf(built.selection, index), errors: evaluate([built.selection], index).errors }).toEqual({
      wargear: [{ name: 'Armoured tracks', count: 1 }],
      errors: [],
    })
  })

  it('offers one optional extra without replacing the required equipment', () => {
    const oneExtra = indexOf({
      sharedSelectionEntries: [
        {
          id: 'transport',
          name: 'Impulsor',
          type: 'unit',
          selectionEntryGroups: [
            {
              id: 'wargear',
              name: 'Wargear',
              selectionEntries: [
                {
                  id: 'hull',
                  name: 'Armoured hull',
                  type: 'upgrade',
                  constraints: [
                    { id: 'hull-min', type: 'min', value: 1, field: 'selections', scope: 'parent' },
                    { id: 'hull-max', type: 'max', value: 1, field: 'selections', scope: 'parent' },
                  ],
                },
                {
                  id: 'stubber',
                  name: 'Ironhail heavy stubber',
                  type: 'upgrade',
                  constraints: [{ id: 'stubber-max', type: 'max', value: 1, field: 'selections', scope: 'parent' }],
                },
              ],
            },
          ],
        },
      ],
    })

    expect(buildUnit('transport', oneExtra)?.choices).toContainEqual(
      expect.objectContaining({
        key: 'wargear',
        optional: true,
        options: [expect.objectContaining({ id: 'stubber', name: 'Ironhail heavy stubber', max: 1 })],
      }),
    )
    expect(wargearOf(buildUnit('transport', oneExtra, undefined, { wargear: 'stubber' })!.selection, oneExtra)).toEqual([
      { name: 'Armoured hull', count: 1 },
      { name: 'Ironhail heavy stubber', count: 1 },
    ])
  })
})

describe('a replacement group whose default is relaxed by a modifier', () => {
  const index = indexOf({
    sharedSelectionEntries: [
      {
        id: 'champion',
        name: 'Champion',
        type: 'model',
        selectionEntryGroups: [
          {
            id: 'weapons',
            name: 'Weapons',
            constraints: [
              { id: 'weapons-min', type: 'min', value: 1, field: 'selections', scope: 'parent' },
              { id: 'weapons-max', type: 'max', value: 1, field: 'selections', scope: 'parent' },
            ],
            defaultSelectionEntryId: 'knife-link',
            entryLinks: [
              {
                id: 'knife-link',
                name: 'Plague knives',
                type: 'selectionEntry',
                targetId: 'knives',
                modifiers: [{ type: 'set', field: 'knives-min', value: 0 }],
              },
            ],
            selectionEntries: [
              {
                id: 'fist',
                name: 'Power fist',
                type: 'upgrade',
                constraints: [{ id: 'fist-max', type: 'max', value: 1, field: 'selections', scope: 'parent' }],
              },
            ],
          },
        ],
      },
      {
        id: 'knives',
        name: 'Plague knives',
        type: 'upgrade',
        constraints: [
          { id: 'knives-min', type: 'min', value: 1, field: 'selections', scope: 'parent' },
          { id: 'knives-max', type: 'max', value: 1, field: 'selections', scope: 'parent' },
        ],
      },
    ],
  })

  it('offers the default and its replacement', () => {
    expect(buildUnit('champion', index)?.choices[0]).toMatchObject({
      key: 'weapons',
      chosen: 'knife-link',
      options: [
        { id: 'fist', name: 'Power fist' },
        { id: 'knife-link', name: 'Plague knives' },
      ],
    })
  })

  it('replaces the default without leaving both weapons selected', () => {
    const built = buildUnit('champion', index, undefined, { weapons: 'fist' })!

    expect({ wargear: wargearOf(built.selection, index), errors: evaluate([built.selection], index).errors }).toEqual({
      wargear: [{ name: 'Power fist', count: 1 }],
      errors: [],
    })
  })
})

describe('a choice closed by the current loadout', () => {
  const index = indexOf({
    sharedSelectionEntries: [
      {
        id: 'champion',
        name: 'Champion',
        type: 'model',
        selectionEntries: [{ id: 'rifle', name: 'Rifle', type: 'upgrade', constraints: mandatory('rifle-min') }],
        selectionEntryGroups: [
          {
            id: 'melee',
            name: 'Melee weapon',
            constraints: [{ id: 'melee-max', type: 'max', value: 1, field: 'selections', scope: 'parent' }],
            modifiers: [
              {
                type: 'set',
                field: 'melee-max',
                value: 0,
                conditions: [{ type: 'atLeast', value: 1, field: 'selections', scope: 'parent', childId: 'rifle' }],
              },
            ],
            selectionEntries: [
              { id: 'sword', name: 'Sword', type: 'upgrade' },
              { id: 'fist', name: 'Power fist', type: 'upgrade' },
            ],
          },
        ],
      },
    ],
  })

  it('keeps the replacement available so another edit can reopen it', () => {
    expect(buildUnit('champion', index)?.choices).toContainEqual(expect.objectContaining({ name: 'Melee weapon', room: 1 }))
  })
})

describe('who the data lets a list nominate as its Warlord', () => {
  // A tank carries the entry only underneath an upgrade a detachment unlocks, and the
  // data hides it until then. Walking past that offered a crown to every vehicle.
  const index = indexOf({
    sharedSelectionEntries: [
      {
        id: 'captain',
        name: 'Captain',
        type: 'model',
        entryLinks: [{ id: 'captain-warlord', targetId: 'warlord', type: 'selectionEntry' }],
      },
      {
        id: 'tank',
        name: 'Land Raider',
        type: 'unit',
        entryLinks: [{ id: 'tank-ace', targetId: 'ace', type: 'selectionEntry' }],
      },
      {
        id: 'ace',
        name: 'Tank Ace Character',
        type: 'upgrade',
        constraints: [{ id: 'ace-max', type: 'max', value: 1, field: 'selections', scope: 'parent' }],
        modifiers: [
          {
            type: 'set',
            value: true,
            field: 'hidden',
            conditions: [{ type: 'lessThan', value: 1, field: 'selections', scope: 'roster', childId: 'headhunters' }],
          },
        ],
        // The crown is inside the upgrade and guarded by it, so buying the upgrade is
        // what puts it within reach.
        entryLinks: [
          {
            id: 'ace-warlord',
            targetId: 'warlord',
            type: 'selectionEntry',
            modifiers: [
              {
                type: 'set',
                value: true,
                field: 'hidden',
                conditions: [
                  { type: 'notInstanceOf', value: 1, field: 'selections', scope: 'ancestor', childId: 'ace', includeChildSelections: true },
                ],
              },
            ],
          },
        ],
      },
      { id: 'warlord', name: 'Warlord', type: 'upgrade' },
      { id: 'headhunters', name: 'Headhunter Task Force', type: 'upgrade' },
    ],
  })

  it('offers the crown to a character', () => {
    expect(buildUnit('captain', index)!.toggles.map((toggle) => toggle.name)).toEqual(['Warlord'])
  })

  it('evaluates a shared crown against its enclosing root entry', () => {
    const rootEntryIndex = indexOf({
      categoryEntries: [{ id: 'character', name: 'Character' }],
      sharedSelectionEntries: [
        {
          id: 'captain',
          name: 'Captain',
          type: 'model',
          categoryLinks: [{ id: 'captain-character', targetId: 'character' }],
          entryLinks: [{ id: 'captain-warlord', targetId: 'warlord', type: 'selectionEntry' }],
        },
        {
          id: 'warlord',
          name: 'Warlord',
          type: 'upgrade',
          modifiers: [
            {
              type: 'set',
              field: 'hidden',
              value: true,
              conditions: [{ type: 'notInstanceOf', value: 1, field: 'selections', scope: 'root-entry', childId: 'character' }],
            },
          ],
        },
      ],
    })

    expect(buildUnit('captain', rootEntryIndex)!.toggles.map((toggle) => toggle.name)).toEqual(['Warlord'])
  })

  it('keeps it from a tank whose detachment does not make it a character', () => {
    expect(buildUnit('tank', index)!.toggles).toEqual([])
  })

  it('hands the crown over once the detachment is taken and the upgrade with it', () => {
    const roster = [{ id: 'headhunters', count: 1 }]
    const offered = buildUnit('tank', index, undefined, undefined, { roster })!
    expect(offered.choices.map((choice) => choice.name)).toEqual(['Tank Ace Character'])
    expect(offered.toggles).toEqual([])

    const ace = offered.choices[0]
    const crowned = buildUnit('tank', index, undefined, { [ace?.key ?? '']: ace?.options[0]?.id ?? '' }, { roster })!
    expect(crowned.toggles.map((toggle) => toggle.name)).toEqual(['Warlord'])
  })

  it('marks the crown required on a unit that must be the Warlord', () => {
    const forced = indexOf({
      sharedSelectionEntries: [
        {
          id: 'primarch',
          name: 'Primarch',
          type: 'model',
          entryLinks: [{ id: 'primarch-warlord', targetId: 'warlord', type: 'selectionEntry', constraints: mandatory('primarch-min') }],
        },
        { id: 'warlord', name: 'Warlord', type: 'upgrade' },
      ],
    })

    expect(buildUnit('primarch', forced)!.toggles).toEqual([{ key: 'primarch-warlord', name: 'Warlord', selected: true, required: true }])
  })

  it('marks the crown required when a modifier raises its minimum', () => {
    const raised = indexOf({
      sharedSelectionEntries: [
        {
          id: 'commander',
          name: 'Commander',
          type: 'model',
          entryLinks: [
            {
              id: 'commander-warlord',
              targetId: 'warlord',
              type: 'selectionEntry',
              constraints: [{ id: 'commander-min', type: 'min', value: 0, field: 'selections', scope: 'parent' }],
              modifiers: [
                {
                  type: 'increment',
                  value: 1,
                  field: 'commander-min',
                  conditions: [{ type: 'atLeast', value: 0, field: 'selections', scope: 'roster', childId: 'warlord' }],
                },
              ],
            },
          ],
        },
        { id: 'warlord', name: 'Warlord', type: 'upgrade' },
      ],
    })

    expect(buildUnit('commander', raised)!.toggles[0]?.required).toBe(true)
  })

  it('leaves the crown optional on an ordinary character', () => {
    expect(buildUnit('captain', index)!.toggles[0]?.required).toBeUndefined()
  })

  it('leaves the crown out of the wargear, since it is not a thing the unit carries', () => {
    expect(buildUnit('captain', index)!.choices).toEqual([])
  })
})

describe('a squad grown past its minimum', () => {
  // The Terminator Assault Squad lists its storm-shield models before its default claws.
  const index = indexOf({
    sharedSelectionEntries: [
      {
        id: 'assault',
        name: 'Terminator Assault Squad',
        type: 'unit',
        selectionEntryGroups: [
          {
            id: 'terminators',
            name: 'Assault Terminators',
            defaultSelectionEntryId: 'claws',
            constraints: [
              { id: 'terminators-min', type: 'min', value: 5, field: 'selections', scope: 'parent' },
              { id: 'terminators-max', type: 'max', value: 10, field: 'selections', scope: 'parent' },
            ],
            selectionEntries: [
              {
                id: 'shields',
                name: 'Assault Terminator w/ Thunder Hammer & Storm Shield',
                type: 'model',
                constraints: [{ id: 'shields-max', type: 'max', value: 9, field: 'selections', scope: 'parent' }],
                selectionEntries: [
                  {
                    id: 'shield',
                    name: 'Storm Shield',
                    type: 'upgrade',
                    costs: [{ typeId: PTS, name: 'pts', value: 5 }],
                    constraints: mandatory('shield-min'),
                  },
                ],
              },
              {
                id: 'claws',
                name: 'Assault Terminator w/ Twin Lightning Claws',
                type: 'model',
                constraints: [{ id: 'claws-max', type: 'max', value: 9, field: 'selections', scope: 'parent' }],
                selectionEntries: [{ id: 'claw', name: 'Twin Lightning Claws', type: 'upgrade', constraints: mandatory('claw-min') }],
              },
              {
                id: 'sergeant',
                name: 'Assault Terminator Sergeant',
                type: 'model',
                constraints: [
                  ...mandatory('sergeant-min'),
                  { id: 'sergeant-max', type: 'max', value: 1, field: 'selections', scope: 'parent' },
                ],
              },
            ],
          },
        ],
      },
    ],
  })

  it('adds models of the kind the squad defaults to', () => {
    expect(wargearOf(buildUnit('assault', index, 10)!.selection, index)).toEqual([{ name: 'Twin Lightning Claws', count: 9 }])
  })
})

describe('a squad resized between its smallest and largest builds', () => {
  const armed = (id: string, name: string, weapon: string, constraints: SelectionEntry['constraints']): SelectionEntry => ({
    id,
    name,
    type: 'model',
    constraints,
    selectionEntries: [{ id: `${id}-weapon`, name: weapon, type: 'upgrade', constraints: mandatory(`${id}-weapon-min`) }],
  })
  const bounded = (id: string, min: number, max: number) => [
    ...(min ? [{ id: `${id}-min`, type: 'min' as const, value: min, field: 'selections', scope: 'parent' }] : []),
    { id: `${id}-max`, type: 'max' as const, value: max, field: 'selections', scope: 'parent' },
  ]
  const leader = (id: string, weapon: string) => ({
    id: `${id}-group`,
    name: id,
    selectionEntries: [armed(id, id, weapon, bounded(id, 1, 1))],
  })
  const carried = (unit: string, index: ReturnType<typeof indexOf>, models: number) => {
    const built = buildUnit(unit, index, models)!
    expect(evaluate([built.selection], index).errors).toEqual([])
    return Object.fromEntries(wargearOf(built.selection, index).map((piece) => [piece.name, piece.count]))
  }

  // Reavers: two to five riders with no default, beside two kinds of rider with a special weapon the player may add.
  it('grows the riders it must field rather than adding a special weapon', () => {
    const index = indexOf({
      sharedSelectionEntries: [
        {
          id: 'reavers',
          name: 'Reavers',
          type: 'unit',
          selectionEntryGroups: [
            {
              id: 'riders',
              name: '2-5 Reavers',
              constraints: bounded('riders', 2, 5),
              selectionEntries: [
                armed('rider', 'Reaver', 'Splinter rifle', bounded('rider', 2, 5)),
                armed('blaster', 'Reaver with Blaster', 'Blaster', bounded('blaster', 0, 2)),
                armed('lance', 'Reaver with Heat Lance', 'Heat lance', bounded('lance', 0, 2)),
              ],
            },
            leader('champion', 'Champion rifle'),
          ],
        },
      ],
    })

    for (const models of [4, 5, 6]) expect(carried('reavers', index, models)).toEqual({ 'Splinter rifle': models - 1, 'Champion rifle': 1 })
  })

  // The same riders stating only their minimum, so that the group alone caps them.
  it('grows riders the group alone caps rather than adding a special weapon', () => {
    const index = indexOf({
      sharedSelectionEntries: [
        {
          id: 'reavers',
          name: 'Reavers',
          type: 'unit',
          selectionEntryGroups: [
            {
              id: 'riders',
              name: '2-5 Reavers',
              constraints: bounded('riders', 2, 5),
              selectionEntries: [
                armed('rider', 'Reaver', 'Splinter rifle', [
                  { id: 'rider-min', type: 'min', value: 2, field: 'selections', scope: 'parent' },
                ]),
                armed('blaster', 'Reaver with Blaster', 'Blaster', bounded('blaster', 0, 2)),
              ],
            },
            leader('champion', 'Champion rifle'),
          ],
        },
      ],
    })

    for (const models of [4, 6]) expect(carried('reavers', index, models)).toEqual({ 'Splinter rifle': models - 1, 'Champion rifle': 1 })
  })

  // Neophyte Hybrids: the group defaults to a body it must field four of, listed beside an icon and heavy weapons.
  it('grows the default body rather than adding an icon or a heavy weapon', () => {
    const index = indexOf({
      sharedSelectionEntries: [
        {
          id: 'neophytes',
          name: 'Neophyte Hybrids',
          type: 'unit',
          selectionEntryGroups: [
            {
              id: 'hybrids',
              name: '9-19 Neophyte Hybrids',
              defaultSelectionEntryId: 'firearm',
              constraints: bounded('hybrids', 9, 19),
              selectionEntries: [
                armed('firearm', 'Neophyte Hybrid w/ Hybrid Firearm', 'Hybrid firearm', bounded('firearm', 4, 19)),
                armed('icon', 'Neophyte Hybrid w/ Cult Icon', 'Cult Icon', bounded('icon', 0, 1)),
                armed('heavy', 'Neophyte Hybrid w/ Heavy Weapon', 'Mining laser', bounded('heavy', 0, 4)),
              ],
            },
            leader('neophyte-leader', 'Leader autopistol'),
          ],
        },
      ],
    })

    for (const models of [11, 12, 15, 19, 20])
      expect(carried('neophytes', index, models)).toEqual({ 'Hybrid firearm': models - 1, 'Leader autopistol': 1 })
  })

  // Squighog Boyz list their one-to-two Nobs first; a second Nob comes with the squad's size, not before its Boyz.
  it('grows the squad before another model it must field', () => {
    const index = indexOf({
      sharedSelectionEntries: [
        {
          id: 'squighogs',
          name: 'Squighog Boyz',
          type: 'unit',
          selectionEntryGroups: [
            { id: 'nobs', name: '1-2 Nobs', selectionEntries: [armed('nob', 'Nob', 'Big choppa', bounded('nob', 1, 2))] },
            { id: 'boyz', name: '3-6 Boyz', selectionEntries: [armed('boy', 'Boy', 'Stikka', bounded('boy', 3, 6))] },
          ],
        },
      ],
    })

    expect(carried('squighogs', index, 5)).toEqual({ 'Big choppa': 1, Stikka: 4 })
  })

  // Intercessors saved at ten with a grenade launcher, and Bullgryn saved with mauls: the bodies grow around what the
  // pick saved instead of filling the squad before its specialist and its weapons are laid out. A pick that saved only
  // its weapons takes no specialist it never asked for.
  it('keeps the specialist and the weapons a saved pick asked for, and adds none it did not', () => {
    const index = indexOf({
      sharedSelectionEntries: [
        {
          id: 'intercessors',
          name: 'Intercessor Squad',
          type: 'unit',
          selectionEntryGroups: [
            {
              id: 'squad',
              name: 'Intercessors',
              constraints: bounded('squad', 5, 10),
              selectionEntries: [
                armed('sergeant', 'Intercessor Sergeant', 'Sergeant pistol', bounded('sergeant', 1, 1)),
                {
                  id: 'trooper',
                  name: 'Intercessor',
                  type: 'model',
                  constraints: bounded('trooper', 4, 9),
                  selectionEntryGroups: [
                    {
                      id: 'arms',
                      name: 'Weapon',
                      defaultSelectionEntryId: 'rifle',
                      constraints: bounded('arms', 1, 1),
                      selectionEntries: [
                        { id: 'rifle', name: 'Bolt rifle', type: 'upgrade' },
                        { id: 'maul', name: 'Maul', type: 'upgrade' },
                      ],
                    },
                  ],
                },
                armed('launcher', 'Intercessor w/ Grenade Launcher', 'Grenade launcher', bounded('launcher', 0, 2)),
              ],
            },
          ],
        },
      ],
    })
    const saved = (spreads: Record<string, Record<string, number>>, models = 10) => {
      const built = buildUnit('intercessors', index, models, undefined, { spreads })!
      expect(evaluate([built.selection], index).errors).toEqual([])
      return Object.fromEntries(wargearOf(built.selection, index).map((piece) => [piece.name, piece.count]))
    }

    expect(saved({ squad: { launcher: 1 } })).toEqual({ 'Sergeant pistol': 1, 'Bolt rifle': 8, 'Grenade launcher': 1 })
    expect(saved({ squad: { launcher: 1 }, 'squad/trooper/arms': { rifle: 5, maul: 3 } })).toEqual({
      'Sergeant pistol': 1,
      'Bolt rifle': 5,
      Maul: 3,
      'Grenade launcher': 1,
    })
    expect(saved({ 'squad/trooper/arms': { rifle: 4, maul: 0 } }, 6)).toEqual({ 'Sergeant pistol': 1, 'Bolt rifle': 5 })
  })

  // The same, with the specialist in a group of its own that holds one: a choice offering only him is no way to size it.
  it('adds no specialist from a choice of his own that a saved pick did not ask for', () => {
    const index = indexOf({
      sharedSelectionEntries: [
        {
          id: 'squad',
          name: 'Squad',
          type: 'unit',
          selectionEntryGroups: [
            {
              id: 'troopers',
              name: '5-10 Troopers',
              constraints: bounded('troopers', 5, 10),
              selectionEntries: [
                {
                  id: 'trooper',
                  name: 'Trooper',
                  type: 'model',
                  constraints: bounded('trooper', 5, 10),
                  selectionEntryGroups: [
                    {
                      id: 'arms',
                      name: 'Weapon',
                      defaultSelectionEntryId: 'rifle',
                      constraints: bounded('arms', 1, 1),
                      selectionEntries: [
                        { id: 'rifle', name: 'Rifle', type: 'upgrade' },
                        { id: 'flamer', name: 'Flamer', type: 'upgrade' },
                      ],
                    },
                  ],
                },
              ],
            },
            {
              id: 'special',
              name: 'Gunner',
              constraints: bounded('special', 0, 1),
              selectionEntries: [armed('gunner', 'Gunner', 'Heavy gun', bounded('gunner', 0, 1))],
            },
          ],
        },
      ],
    })
    const built = buildUnit('squad', index, 6, undefined, { spreads: { 'troopers/trooper/arms': { rifle: 4, flamer: 1 } } })!

    expect(evaluate([built.selection], index).errors).toEqual([])
    expect(Object.fromEntries(wargearOf(built.selection, index).map((piece) => [piece.name, piece.count]))).toEqual({ Rifle: 5, Flamer: 1 })
  })

  // A pick that saved its choices alone, as a VS Data pick translated from its loadout does, is sized around them as it
  // was when saved; only a pick that saved nothing grows its plain bodies first.
  const chosen = (
    unit: string,
    index: ReturnType<typeof indexOf>,
    models: number,
    choices?: Record<string, string>,
    spreads?: Record<string, Record<string, number>>,
  ) => {
    const built = buildUnit(unit, index, models, choices, spreads && { spreads })!
    expect(evaluate([built.selection], index).errors).toEqual([])
    return Object.fromEntries(wargearOf(built.selection, index).map((piece) => [piece.name, piece.count]))
  }
  const weapons = (id: string, kept: string, other: string) => ({
    id,
    name: 'Weapon',
    defaultSelectionEntryId: kept,
    constraints: bounded(id, 1, 1),
    selectionEntries: [
      { id: kept, name: kept, type: 'upgrade' as const },
      { id: other, name: other, type: 'upgrade' as const },
    ],
  })

  // Bullgryn: two to five bodies only their group caps, saved with mauls.
  it('keeps the weapon a pick chose for the bodies it grows', () => {
    const index = indexOf({
      sharedSelectionEntries: [
        {
          id: 'bullgryns',
          name: 'Bullgryn Squad',
          type: 'unit',
          selectionEntryGroups: [
            {
              id: 'bodies',
              name: '2-5 Bullgryns',
              defaultSelectionEntryId: 'bullgryn',
              constraints: bounded('bodies', 2, 5),
              selectionEntries: [
                { id: 'bullgryn', name: 'Bullgryn', type: 'model', selectionEntryGroups: [weapons('arms', 'Gauntlet', 'Maul')] },
              ],
            },
            leader('bone-ead', 'Leader gauntlet'),
          ],
        },
      ],
    })

    for (const models of [4, 6])
      expect(chosen('bullgryns', index, models, { 'bodies/bullgryn/arms': 'Maul' })).toEqual({ Maul: models - 1, 'Leader gauntlet': 1 })
  })

  // Sword Brethren: four to ten brothers beside up to two with lightning claws, saved with power weapons, or with an
  // Upgrade and their brothers' weapons, whose spreads hold no count for the brother with claws.
  it('keeps the specialist a pick that saved choices was sized with', () => {
    const index = indexOf({
      sharedSelectionEntries: [
        {
          id: 'brethren',
          name: 'Sword Brethren',
          type: 'unit',
          selectionEntryGroups: [
            {
              id: 'brothers',
              name: 'Sword Brethren',
              constraints: bounded('brothers', 4, 10),
              selectionEntries: [
                {
                  id: 'brother',
                  name: 'Sword Brother',
                  type: 'model',
                  constraints: bounded('brother', 4, 10),
                  selectionEntryGroups: [weapons('melee', 'Chainsword', 'Power weapon')],
                },
                armed('claws', 'Sword Brother w/ Lightning Claws', 'Lightning claws', [
                  { id: 'claws-max', type: 'max', value: 2, field: 'selections', scope: 'parent' },
                ]),
              ],
            },
            {
              id: 'upgrades',
              name: 'Upgrades',
              constraints: bounded('upgrades', 0, 1),
              selectionEntries: [{ id: 'Heirloom', name: 'Heirloom', type: 'upgrade' }],
            },
          ],
        },
      ],
    })
    const weaponsSaved = { 'brothers/brother/melee': { Chainsword: 4, 'Power weapon': 0 } }

    expect(chosen('brethren', index, 5, { 'brothers/brother/melee': 'Power weapon' })).toEqual({ 'Power weapon': 4, 'Lightning claws': 1 })
    expect(chosen('brethren', index, 5, { upgrades: 'Heirloom' }, weaponsSaved)).toEqual({
      Chainsword: 4,
      'Lightning claws': 1,
      Heirloom: 1,
    })
    expect(chosen('brethren', index, 5)).toEqual({ Chainsword: 5 })
    expect(chosen('brethren', index, 5, undefined, weaponsSaved)).toEqual({ Chainsword: 5 })
  })
})

describe('a specialist that lowers its squadmates’ minimum', () => {
  // An Intercessor with a grenade launcher stands in for one of the four Intercessors a
  // five-model squad must field: the data lowers their minimum once one is taken.
  const index = indexOf({
    sharedSelectionEntries: [
      {
        id: 'intercessors',
        name: 'Intercessor Squad',
        type: 'unit',
        selectionEntryGroups: [
          {
            id: 'squad',
            name: 'Intercessors',
            constraints: [
              { id: 'squad-min', type: 'min', value: 5, field: 'selections', scope: 'parent' },
              { id: 'squad-max', type: 'max', value: 10, field: 'selections', scope: 'parent' },
            ],
            selectionEntries: [
              {
                id: 'sergeant',
                name: 'Intercessor Sergeant',
                type: 'model',
                constraints: [
                  ...mandatory('sergeant-min'),
                  { id: 'sergeant-max', type: 'max', value: 1, field: 'selections', scope: 'parent' },
                ],
              },
              {
                id: 'trooper',
                name: 'Intercessor',
                type: 'model',
                constraints: [
                  { id: 'trooper-min', type: 'min', value: 4, field: 'selections', scope: 'parent' },
                  { id: 'trooper-max', type: 'max', value: 9, field: 'selections', scope: 'parent' },
                ],
                modifiers: [
                  {
                    type: 'decrement',
                    field: 'trooper-min',
                    value: 1,
                    conditions: [{ type: 'atLeast', value: 1, field: 'selections', scope: 'intercessors', childId: 'launcher' }],
                  },
                ],
              },
              {
                id: 'launcher',
                name: 'Intercessor w/ Grenade Launcher',
                type: 'model',
                constraints: [{ id: 'launcher-max', type: 'max', value: 2, field: 'selections', scope: 'parent' }],
              },
            ],
          },
        ],
      },
    ],
  })
  const launchers = (models: number) =>
    buildUnit('intercessors', index, models)!
      .choices.flatMap((choice) => choice.options)
      .find((option) => option.id === 'launcher')?.max

  it('may replace one of a five-model squad', () => {
    expect(launchers(5)).toBe(1)
  })

  it('answers to its own limit in a full squad', () => {
    expect(launchers(10)).toBe(2)
  })
})

describe('an enhancement a unit upgrade opens', () => {
  // A Trygon takes Trygon Prime only once its Character upgrade makes it a character,
  // and the data hides the enhancements until the unit it roots holds that upgrade.
  const index = indexOf({
    sharedSelectionEntries: [
      {
        id: 'trygon',
        name: 'Trygon',
        type: 'model',
        selectionEntries: [
          {
            id: 'trygon-character',
            name: 'Trygon Character upgrade',
            type: 'upgrade',
            constraints: [{ id: 'trygon-character-max', type: 'max', value: 1, field: 'selections', scope: 'parent' }],
          },
        ],
        selectionEntryGroups: [
          {
            id: 'trygon-enhancements',
            name: 'Enhancements',
            constraints: [{ id: 'trygon-enhancements-max', type: 'max', value: 1, field: 'selections', scope: 'parent' }],
            modifiers: [
              {
                type: 'set',
                field: 'hidden',
                value: true,
                conditions: [
                  {
                    type: 'lessThan',
                    value: 1,
                    field: 'selections',
                    scope: 'root-entry',
                    childId: 'trygon-character',
                    includeChildSelections: true,
                  },
                ],
              },
            ],
            selectionEntries: [{ id: 'trygon-prime', name: 'Trygon Prime', type: 'upgrade' }],
          },
        ],
      },
    ],
  })
  const offered = (choices: Record<string, string>) => buildUnit('trygon', index, undefined, choices)!.choices.map((choice) => choice.name)

  it('stays closed without the upgrade', () => {
    expect(offered({})).toEqual(['Trygon Character upgrade'])
  })

  it('opens once the unit holds the upgrade', () => {
    expect(offered({ 'trygon-character': 'trygon-character' })).toContain('Enhancements')
  })
})

describe('an option hidden by what squadmates hold', () => {
  // Death Company Intercessors hide the alternate-pistol model while any model keeps its
  // default bolt rifle, and Hernkyn Yaegirs hide each Theyn weapon while the squad holds
  // the other one; the player can change both, so neither closes the option.
  const hiddenWhile = (childId: string, scope: string) => [
    {
      type: 'set' as const,
      field: 'hidden',
      value: true,
      conditions: [{ type: 'atLeast' as const, value: 1, field: 'selections', scope, childId, includeChildSelections: true }],
    },
  ]
  const weapon = (id: string, name: string, modifiers: ReturnType<typeof hiddenWhile> = []) => ({
    id,
    name,
    type: 'upgrade' as const,
    constraints: [{ id: `${id}-max`, type: 'max' as const, value: 1, field: 'selections', scope: 'parent' }],
    modifiers,
  })
  const index = indexOf({
    sharedSelectionEntries: [
      {
        id: 'death-company',
        name: 'Death Company Intercessors',
        type: 'unit',
        selectionEntryGroups: [
          {
            id: 'intercessors',
            name: 'Intercessors',
            defaultSelectionEntryId: 'intercessor',
            constraints: [
              { id: 'intercessors-min', type: 'min', value: 5, field: 'selections', scope: 'parent' },
              { id: 'intercessors-max', type: 'max', value: 10, field: 'selections', scope: 'parent' },
            ],
            selectionEntries: [
              {
                id: 'intercessor',
                name: 'Intercessor',
                type: 'model',
                constraints: [{ id: 'intercessor-max', type: 'max', value: 10, field: 'selections', scope: 'parent' }],
                selectionEntryGroups: [
                  {
                    id: 'intercessor-weapon',
                    name: 'Weapon',
                    defaultSelectionEntryId: 'bolt-rifle',
                    constraints: [
                      ...mandatory('intercessor-weapon-min'),
                      { id: 'intercessor-weapon-max', type: 'max', value: 1, field: 'selections', scope: 'parent' },
                    ],
                    selectionEntries: [weapon('bolt-rifle', 'Bolt rifle'), weapon('chainsword', 'Chainsword')],
                  },
                ],
              },
              {
                id: 'alternate-pistol',
                name: 'Intercessor w/ alternate pistol',
                type: 'model',
                constraints: [{ id: 'alternate-pistol-max', type: 'max', value: 1, field: 'selections', scope: 'parent' }],
                modifiers: hiddenWhile('bolt-rifle', 'parent'),
              },
            ],
          },
        ],
      },
      {
        id: 'yaegirs',
        name: 'Hernkyn Yaegirs',
        type: 'unit',
        selectionEntries: [
          {
            id: 'theyn',
            name: 'Yaegir Theyn',
            type: 'model',
            constraints: [...mandatory('theyn-min'), { id: 'theyn-max', type: 'max', value: 1, field: 'selections', scope: 'parent' }],
            selectionEntryGroups: [
              {
                id: 'theyn-weapon',
                name: 'Weapon',
                defaultSelectionEntryId: 'theyn-shotgun',
                constraints: [
                  ...mandatory('theyn-weapon-min'),
                  { id: 'theyn-weapon-max', type: 'max', value: 1, field: 'selections', scope: 'parent' },
                ],
                selectionEntries: [
                  weapon('theyn-shotgun', 'Bolt shotgun', hiddenWhile('revolver-yaegir', 'yaegirs')),
                  weapon('theyn-revolver', 'Bolt revolver and plasma knife', hiddenWhile('shotgun-yaegir', 'yaegirs')),
                ],
              },
            ],
          },
        ],
        selectionEntryGroups: [
          {
            id: 'hernkyn',
            name: 'Hernkyn Yaegirs',
            defaultSelectionEntryId: 'shotgun-yaegir',
            constraints: [
              { id: 'hernkyn-min', type: 'min', value: 9, field: 'selections', scope: 'parent' },
              { id: 'hernkyn-max', type: 'max', value: 9, field: 'selections', scope: 'parent' },
            ],
            selectionEntries: [
              { id: 'shotgun-yaegir', name: 'Hernkyn Yaegir w/ bolt shotgun', type: 'model' },
              { id: 'revolver-yaegir', name: 'Hernkyn Yaegir w/ revolver and knife', type: 'model' },
            ],
          },
        ],
      },
    ],
  })
  const optionsOf = (entryId: string, name: string) =>
    buildUnit(entryId, index)!
      .choices.filter((choice) => choice.name === name)
      .flatMap((choice) => choice.options.map((option) => option.name))

  it('offers the alternate-pistol model while squadmates keep their bolt rifles', () => {
    expect(optionsOf('death-company', 'Intercessors')).toContain('Intercessor w/ alternate pistol')
  })

  it('offers the Theyn either weapon while the squad holds bolt shotguns', () => {
    expect(optionsOf('yaegirs', 'Weapon')).toContain('Bolt revolver and plasma knife')
  })
})

describe('options inside one model of a squad', () => {
  // "OFFICER model only" is written as a condition on the option's ancestors, and the
  // officer is the model carrying the option, not the unit around it.
  const index = indexOf({
    categoryEntries: [{ id: 'officer', name: 'Officer' }],
    sharedSelectionEntries: [
      {
        id: 'squad',
        name: 'Command Squad',
        type: 'unit',
        selectionEntries: [
          {
            id: 'prime',
            name: 'Tempestor Prime',
            type: 'model',
            constraints: mandatory('prime-min'),
            categoryLinks: [{ id: 'prime-officer', targetId: 'officer' }],
            selectionEntryGroups: [
              {
                id: 'enhancements',
                name: 'Enhancements',
                constraints: [{ id: 'enhancements-max', type: 'max', value: 1, field: 'selections', scope: 'parent' }],
                selectionEntries: [
                  {
                    id: 'vox-array',
                    name: 'Bombast-class Vox-array',
                    type: 'upgrade',
                    modifiers: [
                      {
                        type: 'set',
                        field: 'hidden',
                        value: true,
                        conditions: [{ type: 'notInstanceOf', value: 1, field: 'selections', scope: 'ancestor', childId: 'officer' }],
                      },
                    ],
                  },
                ],
              },
            ],
          },
        ],
      },
      {
        id: 'troops',
        name: 'Shock Troops',
        type: 'unit',
        selectionEntryGroups: [
          {
            id: 'troopers',
            name: '9 Shock Troopers',
            defaultSelectionEntryId: 'trooper',
            constraints: [
              { id: 'troopers-min', type: 'min', value: 9, field: 'selections', scope: 'parent' },
              { id: 'troopers-max', type: 'max', value: 9, field: 'selections', scope: 'parent' },
            ],
            selectionEntries: [
              {
                id: 'trooper',
                name: 'Shock Trooper',
                type: 'model',
                constraints: [
                  { id: 'trooper-min', type: 'min', value: 6, field: 'selections', scope: 'parent' },
                  { id: 'trooper-max', type: 'max', value: 9, field: 'selections', scope: 'parent' },
                ],
                selectionEntries: [{ id: 'lasgun', name: 'Lasgun', type: 'upgrade', constraints: mandatory('lasgun-min') }],
              },
              {
                id: 'vox-trooper',
                name: 'Shock Trooper w/ Vox-caster',
                type: 'model',
                constraints: [{ id: 'vox-trooper-max', type: 'max', value: 1, field: 'selections', scope: 'parent' }],
                selectionEntries: [{ id: 'vox', name: 'Vox-caster', type: 'upgrade', constraints: mandatory('vox-min') }],
              },
            ],
          },
        ],
      },
    ],
  })

  it('leaves the specialist out of a squad sized by a unit composition group', () => {
    const composition = indexOf({
      sharedSelectionEntries: [
        {
          id: 'grenadiers',
          name: 'Grenadier Squad',
          type: 'unit',
          selectionEntryGroups: [
            {
              id: 'composition',
              name: 'Unit Composition',
              defaultSelectionEntryId: 'grenadier',
              constraints: [
                { id: 'composition-min', type: 'min', value: 9, field: 'selections', scope: 'parent' },
                { id: 'composition-max', type: 'max', value: 9, field: 'selections', scope: 'parent' },
              ],
              selectionEntries: [
                {
                  id: 'grenadier',
                  name: 'Grenadier',
                  type: 'model',
                  constraints: [
                    { id: 'grenadier-min', type: 'min', value: 5, field: 'selections', scope: 'parent' },
                    { id: 'grenadier-max', type: 'max', value: 9, field: 'selections', scope: 'parent' },
                  ],
                },
                {
                  id: 'weapons-team',
                  name: 'Heavy Weapons Team',
                  type: 'model',
                  constraints: [{ id: 'weapons-team-max', type: 'max', value: 1, field: 'selections', scope: 'parent' }],
                },
              ],
            },
          ],
        },
      ],
    })

    expect(buildUnit('grenadiers', composition)!.choices[0]?.options).toEqual([expect.objectContaining({ id: 'weapons-team', count: 0 })])
  })

  it('offers an enhancement to the officer model carrying it', () => {
    expect(buildUnit('squad', index)!.choices.flatMap((choice) => choice.options.map((option) => option.name))).toContain(
      'Bombast-class Vox-array',
    )
  })

  it('offers the one specialist a squad can swap a default trooper for', () => {
    expect(buildUnit('troops', index)!.choices).toContainEqual(expect.objectContaining({ key: 'troopers', optional: true }))
  })

  it('takes the specialist body from the default troopers', () => {
    const built = buildUnit('troops', index, 9, undefined, { spreads: { troopers: { 'vox-trooper': 1 } } })!
    expect(wargearOf(built.selection, index)).toEqual([
      { name: 'Lasgun', count: 8 },
      { name: 'Vox-caster', count: 1 },
    ])
  })
})

describe('a squad the data will not let hold two things at once', () => {
  // The catalogue writes "all models must be equipped identically" as an error that
  // fires when the unit holds one of each, since there is no number in it to constrain.
  const forbidsMixing = [
    {
      type: 'add' as const,
      field: 'error',
      value: 'All models must be equipped identically',
      conditionGroups: [
        {
          type: 'and' as const,
          conditions: [
            { type: 'atLeast' as const, value: 1, field: 'selections', scope: 'squad', childId: 'blaster', includeChildSelections: true },
            { type: 'atLeast' as const, value: 1, field: 'selections', scope: 'squad', childId: 'carbine', includeChildSelections: true },
          ],
        },
      ],
    },
  ]

  const squad = (modifiers?: typeof forbidsMixing) =>
    indexOf({
      sharedSelectionEntries: [
        {
          id: 'squad',
          name: 'Immortals',
          type: 'unit',
          modifiers,
          selectionEntries: [
            {
              id: 'body',
              name: 'Immortal',
              type: 'model',
              costs: points(14),
              constraints: [{ id: 'body-min', type: 'min', value: 5, field: 'selections', scope: 'parent' }],
              selectionEntryGroups: [
                {
                  id: 'guns',
                  name: 'Weapons',
                  defaultSelectionEntryId: 'blaster',
                  constraints: [{ id: 'guns-max', type: 'max', value: 1, field: 'selections', scope: 'parent' }],
                  selectionEntries: [
                    { id: 'blaster', name: 'Gauss blaster', type: 'upgrade' },
                    { id: 'carbine', name: 'Tesla carbine', type: 'upgrade' },
                  ],
                },
              ],
            },
          ],
        },
      ],
    })

  it('asks the group once for the whole squad rather than counting it out', () => {
    const guns = buildUnit('squad', squad(forbidsMixing))!.choices.find((choice) => choice.name === 'Weapons')
    expect(guns?.uniform).toBe(true)
    expect(guns?.room).toBe(5)
  })

  /** What the squad ends up holding, which is the whole question here. */
  const carrying = (index: ReturnType<typeof squad>, spread: Record<string, number>) =>
    wargearOf(buildUnit('squad', index, 5, undefined, { spreads: { 'body/guns': spread } })!.selection, index).map((piece) => piece.name)

  it('takes the whole squad to the weapon it was asked for', () => {
    expect(carrying(squad(forbidsMixing), { carbine: 5, blaster: 0 })).toEqual(['Tesla carbine'])
  })

  it('leaves a list that states both exactly as it states it, and lets it be told', () => {
    // A roster pasted in from another builder is the player's, illegal or not. Quietly
    // issuing three of them a different gun is a worse answer than saying so.
    const index = squad(forbidsMixing)
    const built = buildUnit('squad', index, 5, undefined, { spreads: { 'body/guns': { blaster: 3, carbine: 2 } } })!
    expect(wargearOf(built.selection, index).map((piece) => piece.name)).toEqual(['Gauss blaster', 'Tesla carbine'])
    expect(evaluate([built.selection], index).errors.map((error) => error.message)).toEqual(['All models must be equipped identically'])
  })

  it('leaves a group the data says nothing about free to divide itself', () => {
    const index = squad()
    expect(buildUnit('squad', index)!.choices.find((choice) => choice.name === 'Weapons')?.uniform).toBe(false)
    expect(carrying(index, { blaster: 3, carbine: 2 })).toEqual(['Gauss blaster', 'Tesla carbine'])
  })
})

describe('an option that closes every other loadout once one model takes it', () => {
  // "All models in this unit can each have their pistol replaced with 1 Combat Shield",
  // written as every other loadout's cap falling to nothing once the unit holds a shield.
  const closedByShield = (id: string) => [
    {
      type: 'set' as const,
      field: `${id}-max`,
      value: 0,
      conditions: [
        { type: 'atLeast' as const, value: 1, field: 'selections', scope: 'squad', childId: 'shield', includeChildSelections: true },
      ],
    },
  ]
  const capped = (id: string, value: number) => [{ id: `${id}-max`, type: 'max' as const, value, field: 'selections', scope: 'parent' }]
  const index = indexOf({
    sharedSelectionEntries: [
      {
        id: 'squad',
        name: 'Vanguard Veterans',
        type: 'unit',
        selectionEntryGroups: [
          {
            id: 'vets',
            name: 'Veterans',
            defaultSelectionEntryId: 'pistol',
            constraints: [
              { id: 'vets-min', type: 'min', value: 5, field: 'selections', scope: 'parent' },
              { id: 'vets-max', type: 'max', value: 10, field: 'selections', scope: 'parent' },
            ],
            selectionEntries: [
              {
                id: 'pistol',
                name: 'Veteran',
                type: 'model',
                costs: points(20),
                constraints: capped('pistol', 10),
                modifiers: closedByShield('pistol'),
              },
              {
                id: 'plasma',
                name: 'Veteran w/ Plasma',
                type: 'model',
                costs: points(20),
                constraints: capped('plasma', 2),
                modifiers: closedByShield('plasma'),
              },
              {
                id: 'shielded',
                name: 'Veteran w/ Shield',
                type: 'model',
                costs: points(20),
                constraints: capped('shielded', 10),
                selectionEntries: [{ id: 'shield', name: 'Combat Shield', type: 'upgrade', constraints: mandatory('shield-min') }],
              },
            ],
          },
        ],
      },
    ],
  })

  it('marks the option as one the whole squad takes', () => {
    const vets = buildUnit('squad', index)!.choices.find((choice) => choice.name === 'Veterans')
    expect(vets?.options.filter((option) => option.wholeSquad).map((option) => option.id)).toEqual(['shielded'])
  })

  it('gives the shield to models the squad grows by', () => {
    const built = buildUnit('squad', index, 6, undefined, { spreads: { vets: { shielded: 5 } } })!
    expect(wargearOf(built.selection, index)).toEqual([{ name: 'Combat Shield', count: 6 }])
  })
})

describe('an upgrade the data hangs on the unit rather than in a group', () => {
  // A lone yes-or-no needs no group to hold it, so it is written without one: a Chaos
  // unit's icon, an Infiltrator Squad's comms array, a demolition charge. Everything
  // that reads choices looked for a group, so none of them could ever be taken.
  const index = indexOf({
    sharedSelectionEntries: [
      {
        id: 'squad',
        name: 'Breachers',
        type: 'unit',
        selectionEntries: [
          { id: 'body', name: 'Breacher', type: 'model', constraints: mandatory('body-min'), costs: points(20) },
          {
            id: 'charge',
            name: 'Demolition charge',
            type: 'upgrade',
            costs: points(15),
            constraints: [{ id: 'charge-max', type: 'max', value: 1, field: 'selections', scope: 'parent' }],
          },
        ],
      },
    ],
  })

  it('offers it as a choice the list may simply decline', () => {
    const [choice, ...rest] = buildUnit('squad', index)!.choices
    expect(rest).toEqual([])
    expect(choice).toMatchObject({ key: 'charge', name: 'Demolition charge', optional: true, room: 1, chosen: '', carried: false })
    expect(choice?.options).toEqual([{ id: 'charge', name: 'Demolition charge', points: 15, count: 0, min: 0, max: 1 }])
  })

  it('charges for it once when it is taken, and stops when it is put down', () => {
    const bare = buildUnit('squad', index)!
    expect(evaluate([bare.selection], index).points).toBe(20)

    const armed = buildUnit('squad', index, undefined, { charge: 'charge' })!
    expect(evaluate([armed.selection], index).points).toBe(35)
    expect(wargearOf(armed.selection, index)).toEqual([{ name: 'Demolition charge', count: 1 }])
    expect(armed.choices[0]?.chosen).toBe('charge')

    const disarmed = buildUnit('squad', index, undefined, { charge: '' })!
    expect(evaluate([disarmed.selection], index).points).toBe(20)
    expect(disarmed.choices[0]?.chosen).toBe('')
  })
})

describe('weapon capacity on required leaders', () => {
  const index = indexOf({
    sharedSelectionEntries: [
      {
        id: 'squad',
        name: 'Squad',
        type: 'unit',
        selectionEntries: [
          {
            id: 'trooper',
            name: 'Trooper',
            type: 'model',
            constraints: [{ id: 'trooper-min', type: 'min', value: 9, field: 'selections', scope: 'parent' }],
            selectionEntryGroups: [
              {
                id: 'equipment',
                name: 'Equipment',
                constraints: [{ id: 'equipment-max', type: 'max', value: 1, field: 'selections', scope: 'parent' }],
                selectionEntries: [
                  { id: 'scope', name: 'Scope', type: 'upgrade' },
                  { id: 'scanner', name: 'Scanner', type: 'upgrade' },
                ],
              },
            ],
          },
          {
            id: 'leader',
            name: 'Leader',
            type: 'model',
            constraints: [
              { id: 'leader-min', type: 'min', value: 1, field: 'selections', scope: 'parent' },
              { id: 'leader-max', type: 'max', value: 2, field: 'selections', scope: 'parent' },
            ],
            selectionEntryGroups: [
              {
                id: 'weapons',
                name: 'Weapons',
                defaultSelectionEntryId: 'blade',
                constraints: [
                  { id: 'weapon-min', type: 'min', value: 1, field: 'selections', scope: 'parent' },
                  { id: 'weapon-max', type: 'max', value: 1, field: 'selections', scope: 'parent' },
                ],
                selectionEntries: [
                  { id: 'blade', name: 'Blade', type: 'upgrade' },
                  { id: 'axe', name: 'Axe', type: 'upgrade' },
                ],
              },
            ],
          },
        ],
      },
    ],
  })

  it('does not create another required leader from excess saved weapon counts', () => {
    const built = buildUnit('squad', index, 10, undefined, { spreads: { 'leader/weapons': { blade: 2, axe: 0 } } })!
    expect({ models: modelCountOf(built.selection, index), weapons: wargearOf(built.selection, index) }).toEqual({
      models: 10,
      weapons: [{ name: 'Blade', count: 1 }],
    })
  })

  it('counts both selected leaders when their weapons differ', () => {
    const base = defaultSelection('squad', index)!
    const selection = { ...base, selections: base.selections!.map((model) => (model.id === 'leader' ? { ...model, count: 2 } : model)) }
    const split = withUnitSpread(selection, 'leader/weapons', { blade: 1, axe: 1 }, index)
    expect(modelKindsOf('squad', split, index).find((model) => model.name === 'Leader')?.members).toEqual([
      { id: 'leader', choiceKey: null, baseCount: 2 },
    ])
  })

  it.each([1, 2])('offers one weapon slot per selected leader with %s leaders', (leaders) => {
    const base = defaultSelection('squad', index)!
    const selection = {
      ...base,
      selections: base.selections!.map((model) => (model.id === 'leader' ? { ...model, count: leaders } : model)),
    }
    const choice = unitChoices('squad', selection, index).find((candidate) => candidate.key === 'leader/weapons')!
    expect({ room: choice.room, maximums: choice.options.map((option) => option.max) }).toEqual({
      room: leaders,
      maximums: [leaders, leaders],
    })
  })
})

describe('specialists joining the models a unit is sized by', () => {
  const index = indexOf({
    sharedSelectionEntries: [
      {
        id: 'beserks',
        name: 'Beserks',
        type: 'unit',
        selectionEntryGroups: [
          {
            id: 'squad',
            name: '5-10 Beserks',
            constraints: [
              { id: 'squad-min', type: 'min', value: 5, field: 'selections', scope: 'parent' },
              { id: 'squad-max', type: 'max', value: 10, field: 'selections', scope: 'parent' },
            ],
            selectionEntries: [
              {
                id: 'beserk',
                name: 'Beserk',
                type: 'model',
                constraints: [
                  { id: 'beserk-min', type: 'min', value: 3, field: 'selections', scope: 'parent' },
                  { id: 'beserk-max', type: 'max', value: 10, field: 'selections', scope: 'parent' },
                ],
              },
              ...['gauntlets', 'launcher'].map((id) => ({
                id,
                name: `Beserk w/ ${id}`,
                type: 'model' as const,
                constraints: [{ id: `${id}-max`, type: 'max' as const, value: 2, field: 'selections', scope: 'parent' }],
              })),
            ],
          },
        ],
      },
    ],
  })

  it('offers a specialist before the unit holds any', () => {
    const built = buildUnit('beserks', index, 10)!
    const choice = unitChoices('beserks', built.selection, index).find((candidate) => candidate.key === 'squad')
    expect(choice?.options.find((option) => option.id === 'gauntlets')?.max).toBe(2)
  })
})

describe('specialists under a cap that grows with the squad', () => {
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
            constraints: [
              { id: 'sergeant-min', type: 'min', value: 1, field: 'selections', scope: 'parent' },
              { id: 'sergeant-max', type: 'max', value: 1, field: 'selections', scope: 'parent' },
            ],
          },
        ],
        selectionEntryGroups: [
          {
            id: 'bodies',
            name: '4-9 Marines',
            constraints: [
              { id: 'bodies-min', type: 'min', value: 4, field: 'selections', scope: 'parent' },
              { id: 'bodies-max', type: 'max', value: 9, field: 'selections', scope: 'parent' },
            ],
            selectionEntries: [
              {
                id: 'marine',
                name: 'Marine',
                type: 'model',
                constraints: [
                  { id: 'marine-min', type: 'min', value: 2, field: 'selections', scope: 'parent' },
                  { id: 'marine-max', type: 'max', value: 9, field: 'selections', scope: 'parent' },
                ],
              },
            ],
            defaultSelectionEntryId: 'marine',
            selectionEntryGroups: [
              {
                id: 'heavy',
                name: 'Heavy weapons',
                constraints: [{ id: 'heavy-max', type: 'max', value: 2, field: 'selections', scope: 'parent' }],
                modifiers: [
                  {
                    field: 'heavy-max',
                    type: 'set',
                    value: 4,
                    conditions: [
                      {
                        childId: 'model',
                        field: 'selections',
                        includeChildSelections: true,
                        scope: 'squad',
                        type: 'atLeast',
                        value: 10,
                      },
                    ],
                  },
                ],
                selectionEntries: [
                  {
                    id: 'gunner',
                    name: 'Marine w/ cannon',
                    type: 'model',
                    constraints: [{ id: 'gunner-max', type: 'max', value: 4, field: 'selections', scope: 'parent' }],
                  },
                ],
              },
            ],
          },
        ],
      },
    ],
  })

  it('holds what the full size allows when the smallest size could not', () => {
    const built = buildUnit('squad', index, 10, undefined, { spreads: { 'bodies/heavy': { gunner: 4 } } })!

    expect(countAt(built.selection, ['bodies', 'heavy', 'gunner'])).toBe(4)
  })

  it('keeps the squad at the size asked for', () => {
    const built = buildUnit('squad', index, 10, undefined, { spreads: { 'bodies/heavy': { gunner: 4 } } })!

    expect(modelCountOf(built.selection, index)).toBe(10)
  })

  it('leaves room to add the last specialist', () => {
    const built = buildUnit('squad', index, 10, undefined, { spreads: { 'bodies/heavy': { gunner: 3 } } })!
    const choice = unitChoices('squad', built.selection, index).find((candidate) => candidate.key === 'bodies/heavy')

    expect(choice?.options[0]?.max).toBe(4)
  })
})

describe('specialists whose caps grow with the squad and lower each other', () => {
  const perFive = (field: string) => ({
    field,
    type: 'increment' as const,
    value: 1,
    repeats: [
      { childId: 'model', field: 'selections', includeChildSelections: true, repeats: 1, roundUp: false, scope: 'squad', value: 5 },
    ],
  })
  const lessPer = (field: string, childId: string) => ({
    field,
    type: 'decrement' as const,
    value: 1,
    repeats: [{ childId, field: 'selections', includeChildSelections: true, repeats: 1, roundUp: false, scope: 'squad', value: 1 }],
  })
  const index = indexOf({
    sharedSelectionEntries: [
      {
        id: 'squad',
        name: 'Squad',
        type: 'unit',
        selectionEntries: [
          {
            id: 'champion',
            name: 'Champion',
            type: 'model',
            constraints: [
              { id: 'champion-min', type: 'min', value: 1, field: 'selections', scope: 'parent' },
              { id: 'champion-max', type: 'max', value: 1, field: 'selections', scope: 'parent' },
            ],
          },
        ],
        selectionEntryGroups: [
          {
            id: 'bodies',
            name: '9-19 Marines',
            constraints: [
              { id: 'bodies-min', type: 'min', value: 9, field: 'selections', scope: 'parent' },
              { id: 'bodies-max', type: 'max', value: 19, field: 'selections', scope: 'parent' },
            ],
            defaultSelectionEntryId: 'marine',
            selectionEntries: [
              {
                id: 'marine',
                name: 'Marine',
                type: 'model',
                constraints: [
                  { id: 'marine-min', type: 'min', value: 5, field: 'selections', scope: 'parent' },
                  { id: 'marine-max', type: 'max', value: 19, field: 'selections', scope: 'parent' },
                ],
              },
            ],
            selectionEntryGroups: [
              {
                id: 'alternates',
                name: 'Alternate weapons',
                selectionEntries: [
                  {
                    id: 'axe',
                    name: 'Marine w/ axe',
                    type: 'model',
                    constraints: [{ id: 'axe-max', type: 'max', value: 0, field: 'selections', scope: 'parent' }],
                    modifiers: [perFive('axe-max'), lessPer('axe-max', 'sword')],
                  },
                  {
                    id: 'sword',
                    name: 'Marine w/ sword',
                    type: 'model',
                    constraints: [{ id: 'sword-max', type: 'max', value: 0, field: 'selections', scope: 'parent' }],
                    modifiers: [perFive('sword-max'), lessPer('sword-max', 'axe')],
                  },
                ],
              },
            ],
          },
        ],
      },
    ],
  })

  it('holds what the full size allows when the smallest size could not', () => {
    const built = buildUnit('squad', index, 20, undefined, { spreads: { 'bodies/alternates': { axe: 4 } } })!

    expect(countAt(built.selection, ['bodies', 'alternates', 'axe'])).toBe(4)
  })

  it('keeps the squad at the size asked for', () => {
    const built = buildUnit('squad', index, 20, undefined, { spreads: { 'bodies/alternates': { axe: 4 } } })!

    expect(modelCountOf(built.selection, index)).toBe(20)
  })
})

describe('entries a link declares', () => {
  it('offers an option declared on the link beside its target group’s', () => {
    const index = indexOf({
      sharedSelectionEntryGroups: [
        {
          id: 'enhancements',
          name: 'Enhancements',
          constraints: [{ id: 'enhancements-max', type: 'max', value: 1, field: 'selections', scope: 'parent' }],
          selectionEntries: [{ id: 'shared-relic', name: 'Shared Relic', type: 'upgrade' }],
        },
      ],
      sharedSelectionEntries: [
        {
          id: 'knight',
          name: 'Knight',
          type: 'model',
          entryLinks: [
            {
              id: 'knight-enhancements',
              targetId: 'enhancements',
              type: 'selectionEntryGroup',
              selectionEntries: [{ id: 'own-relic', name: 'Own Relic', type: 'upgrade' }],
            },
          ],
        },
      ],
    })
    const options = buildUnit('knight', index)!.choices.flatMap((choice) => choice.options.map((option) => option.name))
    expect(options).toEqual(['Shared Relic', 'Own Relic'])
  })
})

describe('an option kept from bearers of a keyword', () => {
  const index = indexOf({
    categoryEntries: [{ id: 'smith', name: 'Smith' }],
    sharedSelectionEntries: [
      {
        id: 'priest',
        name: 'Priest',
        type: 'model',
        selectionEntryGroups: [
          {
            id: 'enhancements',
            name: 'Enhancements',
            constraints: [{ id: 'enhancements-max', type: 'max', value: 1, field: 'selections', scope: 'parent' }],
            selectionEntries: [
              {
                id: 'reinforcement',
                name: 'Reinforcement',
                type: 'upgrade',
                modifiers: [
                  {
                    type: 'set',
                    field: 'hidden',
                    value: true,
                    conditions: [{ type: 'instanceOf', value: 1, field: 'selections', scope: 'ancestor', childId: 'smith' }],
                  },
                ],
              },
              { id: 'relic', name: 'Relic', type: 'upgrade' },
            ],
          },
        ],
      },
      { id: 'smith', name: 'Smith', type: 'model', categoryLinks: [{ id: 'smith-link', targetId: 'smith' }] },
    ],
  })
  const offered = (roster: string[]) =>
    unitChoices('priest', defaultSelection('priest', index)!, index, {
      roster: roster.map((id) => defaultSelection(id, index)!),
    }).flatMap((choice) => choice.options.map((option) => option.name))

  it('stays offered to a bearer without the keyword while another unit in the list has it', () =>
    expect(offered(['smith'])).toEqual(['Reinforcement', 'Relic']))
})

describe('a squad that must field a second group of models', () => {
  const bounded = (id: string, min: number, max: number) => [
    { id: `${id}-min`, type: 'min' as const, value: min, field: 'selections', scope: 'parent' },
    { id: `${id}-max`, type: 'max' as const, value: max, field: 'selections', scope: 'parent' },
  ]
  const group = (id: string, model: string, min: number, max: number) => ({
    id,
    name: `${min}-${max} ${model}`,
    constraints: bounded(id, min, max),
    defaultSelectionEntryId: model,
    selectionEntries: [{ id: model, name: model, type: 'model' as const, constraints: bounded(model, min, max) }],
  })
  const index = indexOf({
    sharedSelectionEntries: [
      {
        id: 'mob',
        name: 'Mob',
        type: 'unit',
        selectionEntryGroups: [group('mutants', 'mutant', 5, 10), group('torments', 'torment', 3, 6)],
      },
    ],
  })

  it('counts both groups at their largest', () => expect(buildUnit('mob', index)!.size.max).toBe(16))

  it('grows the second group once the squad is full', () => expect(buildUnit('mob', index, 14)!.size.models).toBe(14))
})

describe('a weapon spread on a squad grown to the size asked for', () => {
  const most = (id: string, value: number) => ({ id, type: 'max' as const, value, field: 'selections', scope: 'parent' })
  const fixed = (id: string, name: string, collective?: true) => ({
    id,
    name,
    type: 'upgrade' as const,
    ...(collective ? { collective } : {}),
    constraints: [...mandatory(`${id}-min`), most(`${id}-max`, 1)],
  })
  const weapons = (id: string) => ({
    id,
    name: 'Weapon',
    defaultSelectionEntryId: `${id}-cannon`,
    constraints: [...mandatory(`${id}-min`), most(`${id}-max`, 1)],
    selectionEntries: [
      { id: `${id}-cannon`, name: 'Cannon', type: 'upgrade' as const, constraints: [most(`${id}-cannon-max`, 1)] },
      { id: `${id}-melta`, name: 'Melta', type: 'upgrade' as const, constraints: [most(`${id}-melta-max`, 1)] },
    ],
  })
  const counts = (built: ReturnType<typeof buildUnit>) =>
    Object.fromEntries(wargearOf(built!.selection, indexOfBuilt).map(({ name, count }) => [name, count]))
  let indexOfBuilt: ReturnType<typeof indexOf>

  it('keeps every vehicle’s own gear when one of two takes the other weapon', () => {
    indexOfBuilt = indexOf({
      selectionEntries: [
        {
          id: 'vehicles',
          name: 'Vehicles',
          type: 'unit',
          selectionEntryGroups: [
            {
              id: 'riders',
              name: 'Riders',
              defaultSelectionEntryId: 'vehicle',
              constraints: [...mandatory('riders-min'), most('riders-max', 2)],
              selectionEntries: [
                {
                  id: 'vehicle',
                  name: 'Vehicle',
                  type: 'model',
                  constraints: [most('vehicle-max', 2)],
                  selectionEntryGroups: [
                    {
                      id: 'gear',
                      name: 'Wargear',
                      selectionEntries: [fixed('impact', 'Impact'), fixed('pistol', 'Pistol', true)],
                      selectionEntryGroups: [weapons('weapon')],
                    },
                  ],
                },
              ],
            },
          ],
        },
      ],
    })
    const built = buildUnit('vehicles', indexOfBuilt, 2, undefined, {
      spreads: { 'riders/vehicle/gear/weapon': { 'weapon-cannon': 1, 'weapon-melta': 1 } },
    })
    expect(counts(built)).toEqual({ Impact: 2, Pistol: 2, Cannon: 1, Melta: 1 })
  })

  it('keeps every model’s fists when one of six takes the other weapon', () => {
    indexOfBuilt = indexOf({
      selectionEntries: [
        {
          id: 'brutes',
          name: 'Brutes',
          type: 'unit',
          selectionEntryGroups: [
            {
              id: 'squad',
              name: 'Squad',
              selectionEntries: [
                {
                  id: 'brute',
                  name: 'Brute',
                  type: 'model',
                  constraints: [{ ...mandatory('brute-min')[0]!, value: 2 }, most('brute-max', 5)],
                  selectionEntries: [fixed('fists', 'Fists', true)],
                  selectionEntryGroups: [weapons('arms')],
                },
                {
                  id: 'leader',
                  name: 'Leader',
                  type: 'model',
                  constraints: [...mandatory('leader-min'), most('leader-max', 1)],
                  selectionEntries: [fixed('leader-fists', 'Fists', true)],
                  selectionEntryGroups: [weapons('leader-arms')],
                },
              ],
            },
          ],
        },
      ],
    })
    const built = buildUnit('brutes', indexOfBuilt, 6, undefined, {
      spreads: { 'squad/brute/arms': { 'arms-melta': 1, 'arms-cannon': 4 } },
    })
    expect(counts(built)).toEqual({ Fists: 6, Cannon: 5, Melta: 1 })
  })
})

describe('a saved choice the unit still fields', () => {
  const index = indexOf({
    sharedSelectionEntries: [
      {
        id: 'squad',
        name: 'Squad',
        type: 'unit',
        selectionEntries: [
          {
            id: 'veteran',
            name: 'Veteran',
            type: 'model',
            selectionEntryGroups: [
              {
                id: 'pistol',
                name: 'Pistol',
                selectionEntries: [
                  { id: 'laspistol', name: 'Laspistol', type: 'upgrade' },
                  { id: 'bolt-pistol', name: 'Bolt pistol', type: 'upgrade' },
                ],
              },
            ],
          },
          { id: 'banner', name: 'Banner', type: 'upgrade' },
        ],
      },
    ],
  })
  const squad = {
    id: 'squad',
    selections: [
      { id: 'veteran', count: 2, selections: [{ id: 'pistol', selections: [{ id: 'bolt-pistol', count: 2 }] }] },
      { id: 'veteran', count: 1, selections: [{ id: 'pistol', selections: [{ id: 'laspistol', count: 1 }] }] },
      { id: 'banner', count: 1 },
    ],
  }

  it('finds an option only a later model of a split carries', () =>
    expect(fieldsSavedChoice(squad, 'veteran/pistol', 'laspistol', index)).toBe(true))

  it('reads a lone upgrade whose key ends in the upgrade itself', () =>
    expect(fieldsSavedChoice(squad, 'banner', 'banner', index)).toBe(true))

  it('refuses an option filed under a key the datasheet does not hold', () =>
    expect(
      fieldsSavedChoice(
        { ...squad, selections: [...squad.selections, { id: 'pistol', selections: [{ id: 'laspistol' }] }] },
        'pistol',
        'laspistol',
        index,
      ),
    ).toBe(false))
})
