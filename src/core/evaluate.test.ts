import { describe, expect, it } from 'vitest'
import { buildIndex, type Catalogue, type CatalogueFile, type Modifier } from './catalogue'
import {
  battleSizeSelection,
  enhancementLimit,
  evaluate,
  evaluateForces,
  hiddenByRules,
  keywordIds,
  keywordsBySelection,
  rosterAllowance,
  rosterLimit,
  selectionCountBounds,
  type Selection,
} from './evaluate'

const PTS = 'cost-pts'
const ENHANCEMENTS = 'cost-enhancements'

/** A game system carrying only what a points question needs, plus its kinds of force. */
const system: CatalogueFile = {
  gameSystem: {
    id: 'gs',
    name: 'Test',
    costTypes: [
      { id: PTS, name: 'pts' },
      { id: ENHANCEMENTS, name: 'Enhancements' },
    ],
    forceEntries: [
      {
        id: 'army-roster',
        name: 'Army Roster',
        constraints: [
          { id: 'army-enhancements', type: 'max', value: 2, field: ENHANCEMENTS, scope: 'force', includeChildSelections: true },
        ],
        modifiers: [
          {
            type: 'set',
            field: 'army-enhancements',
            value: 4,
            conditions: [
              {
                type: 'equalTo',
                value: 0,
                field: 'selections',
                scope: 'force',
                childId: 'incursion',
                shared: true,
                includeChildSelections: true,
              },
            ],
          },
        ],
      },
      { id: 'crusade-force', name: 'Crusade Force' },
    ],
    sharedSelectionEntries: [
      {
        id: 'battle-size',
        name: 'Battle Size',
        type: 'upgrade',
        selectionEntryGroups: [
          {
            id: 'battle-size-choices',
            name: 'Battle Size',
            selectionEntries: [
              { id: 'incursion', name: '1. Incursion (1000 Point limit)', type: 'upgrade' },
              { id: 'strike-force', name: '2. Strike Force (2000 Point limit)', type: 'upgrade' },
            ],
          },
        ],
      },
    ],
  },
}

const points = (value: number) => [{ name: 'pts', typeId: PTS, value }]

function indexOf(catalogue: Partial<Catalogue>) {
  return buildIndex([system, { catalogue: { id: 'cat', name: 'Test catalogue', ...catalogue } }], 'test-revision')
}

const evaluateOne = (selection: Selection, catalogue: Partial<Catalogue>) => evaluate([selection], indexOf(catalogue))

describe('costs', () => {
  it('are read from the entry', () => {
    const result = evaluateOne({ id: 'tank' }, { sharedSelectionEntries: [{ id: 'tank', name: 'Tank', type: 'unit', costs: points(150) }] })
    expect(result.points).toBe(150)
  })

  it('are not charged for a collective piece a model kind left at none holds', () => {
    const shield = { id: 'shield', name: 'Storm shield', type: 'upgrade' as const, collective: true, costs: points(5) }
    const result = evaluateOne(
      { id: 'squad', selections: [{ id: 'plain', count: 0, selections: [{ id: 'shield', count: 1 }] }] },
      {
        sharedSelectionEntries: [
          {
            id: 'squad',
            name: 'Squad',
            type: 'unit',
            selectionEntries: [{ id: 'plain', name: 'Terminator', type: 'model', selectionEntries: [shield] }],
          },
        ],
      },
    )
    expect(result.points).toBe(0)
  })

  it('are counted once per selection', () => {
    const result = evaluateOne(
      { id: 'grunt', count: 5 },
      {
        sharedSelectionEntries: [{ id: 'grunt', name: 'Grunt', type: 'model', costs: points(12) }],
      },
    )
    expect(result.points).toBe(60)
  })

  it('are reported under the name the data gives the cost type', () => {
    const result = evaluateOne({ id: 'tank' }, { sharedSelectionEntries: [{ id: 'tank', name: 'Tank', type: 'unit', costs: points(150) }] })
    expect(result.costs.pts).toBe(150)
  })

  it('are measured by a condition at the price a link charges', () => {
    const result = evaluateOne(
      { id: 'squad', selections: [{ id: 'gun-link' }] },
      {
        sharedSelectionEntries: [
          {
            id: 'squad',
            name: 'Squad',
            type: 'unit',
            entryLinks: [{ id: 'gun-link', targetId: 'gun', type: 'selectionEntry', costs: points(20) }],
            modifiers: [
              {
                type: 'increment',
                field: PTS,
                value: 1,
                conditions: [{ type: 'atLeast', value: 20, field: PTS, scope: 'squad', childId: 'any', includeChildSelections: true }],
              },
            ],
          },
          { id: 'gun', name: 'Gun', type: 'upgrade', costs: points(10) },
        ],
      },
    )
    expect(result.points).toBe(21)
  })

  it('applies a conditional base price before multiplying it', () => {
    const result = evaluateOne(
      { id: 'agents', selections: [{ id: 'body', count: 12 }] },
      {
        sharedSelectionEntries: [
          {
            id: 'agents',
            name: 'Agents',
            type: 'unit',
            costs: points(50),
            modifiers: [
              {
                type: 'multiply',
                field: PTS,
                value: 2,
                conditions: [{ type: 'atLeast', value: 7, field: 'selections', scope: 'agents', childId: 'model' }],
              },
              { type: 'set', field: PTS, value: 60 },
            ],
            selectionEntries: [{ id: 'body', name: 'Body', type: 'model' }],
          },
        ],
      },
    )
    expect(result.points).toBe(120)
  })

  it('divides a shared allowance between matching selections', () => {
    const upgrade = {
      id: 'upgrade',
      name: 'Upgrade',
      type: 'upgrade' as const,
      costs: [{ name: 'Enhancements', typeId: ENHANCEMENTS, value: 1 }],
      modifiers: [
        {
          type: 'divide' as const,
          field: ENHANCEMENTS,
          value: 2,
          conditions: [
            {
              type: 'equalTo' as const,
              value: 2,
              field: 'selections',
              scope: 'roster',
              childId: 'upgrade',
              includeChildSelections: true,
            },
          ],
        },
      ],
    }
    const result = evaluate(
      [
        { id: 'unit-one', selections: [{ id: 'upgrade' }] },
        { id: 'unit-two', selections: [{ id: 'upgrade' }] },
      ],
      indexOf({
        sharedSelectionEntries: [
          { id: 'unit-one', name: 'Unit one', type: 'unit', selectionEntries: [upgrade] },
          { id: 'unit-two', name: 'Unit two', type: 'unit', selectionEntries: [upgrade] },
        ],
      }),
    )

    expect({ cost: result.costs.Enhancements, unhandled: result.unhandled }).toEqual({ cost: 1, unhandled: [] })
  })

  describe('of wargear held by several models', () => {
    const armoury = (collective: boolean): Partial<Catalogue> => ({
      sharedSelectionEntries: [
        {
          id: 'squad',
          name: 'Squad',
          type: 'unit',
          selectionEntries: [
            {
              id: 'terminator',
              name: 'Terminator',
              type: 'model',
              selectionEntryGroups: [
                {
                  id: 'weapons',
                  name: 'Weapons',
                  selectionEntries: [{ id: 'shield', name: 'Storm shield', type: 'upgrade', collective, costs: points(5) }],
                },
              ],
            },
          ],
        },
      ],
    })

    it('are charged once for every model holding one', () => {
      const result = evaluateOne(
        { id: 'squad', selections: [{ id: 'terminator', count: 4, selections: [{ id: 'weapons', selections: [{ id: 'shield' }] }] }] },
        armoury(false),
      )
      expect(result.points).toBe(20)
    })

    it('are charged as written when the count is already the unit total', () => {
      const result = evaluateOne(
        {
          id: 'squad',
          selections: [{ id: 'terminator', count: 4, selections: [{ id: 'weapons', selections: [{ id: 'shield', count: 4 }] }] }],
        },
        armoury(true),
      )
      expect(result.points).toBe(20)
    })
  })
})

describe('per-model parent constraints', () => {
  const catalogue = (): Partial<Catalogue> => ({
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
                id: 'pistol-option',
                name: 'Pistol Option',
                constraints: [{ id: 'pistol-max', type: 'max', value: 1, field: 'selections', scope: 'parent' }],
                selectionEntries: [
                  {
                    id: 'pistol',
                    name: 'Pistol',
                    type: 'upgrade',
                    constraints: [{ id: 'pistol-entry-max', type: 'max', value: 1, field: 'selections', scope: 'parent' }],
                  },
                ],
              },
            ],
          },
        ],
      },
    ],
  })

  it('holds an unmarked option to its limit on every model of an aggregated entry', () => {
    const result = evaluateOne(
      {
        id: 'squad',
        selections: [{ id: 'veteran', count: 4, selections: [{ id: 'pistol-option', selections: [{ id: 'pistol' }] }] }],
      },
      catalogue(),
    )

    expect(result.errors).toEqual([])
  })

  it('reads an unmarked option under an aggregated entry as what each model holds', () => {
    const result = evaluateOne(
      {
        id: 'squad',
        selections: [{ id: 'veteran', count: 4, selections: [{ id: 'pistol-option', selections: [{ id: 'pistol', count: 2 }] }] }],
      },
      catalogue(),
    )

    expect(result.errors.map((error) => error.message)).toEqual(['allows at most 1, has 2', 'allows at most 1, has 2'])
  })

  it('accepts a per-model minimum that every model of an aggregated entry meets', () => {
    const data = catalogue()
    data.sharedSelectionEntries![0]!.selectionEntries![0]!.selectionEntryGroups![0]!.constraints = [
      { id: 'pistol-min', type: 'min', value: 2, field: 'selections', scope: 'parent' },
    ]
    const result = evaluateOne(
      {
        id: 'squad',
        selections: [{ id: 'veteran', count: 2, selections: [{ id: 'pistol-option', selections: [{ id: 'pistol', count: 2 }] }] }],
      },
      data,
    )

    expect(result.errors.filter((error) => error.entryId === 'pistol-option')).toEqual([])
  })

  it('counts an unmarked mandatory group and upgrade once for every aggregated model', () => {
    const data = catalogue()
    const veteran = data.sharedSelectionEntries?.[0]?.selectionEntries?.[0]
    veteran!.selectionEntries = [
      {
        id: 'combat-weapon',
        name: 'Close combat weapon',
        type: 'upgrade',
        constraints: [{ id: 'combat-min', type: 'min', value: 1, field: 'selections', scope: 'parent' }],
      },
    ]
    veteran!.selectionEntryGroups![0]!.constraints!.push({
      id: 'pistol-min',
      type: 'min',
      value: 1,
      field: 'selections',
      scope: 'parent',
    })

    const result = evaluateOne(
      {
        id: 'squad',
        selections: [
          {
            id: 'veteran',
            count: 3,
            selections: [{ id: 'combat-weapon' }, { id: 'pistol-option', selections: [{ id: 'pistol' }] }],
          },
        ],
      },
      data,
    )

    expect(result.errors).toEqual([])
  })
})

/**
 * The shape every squad in the real data uses: one price on the unit, replaced by
 * a bigger one once enough models are in the group beneath it.
 */
const squad = (): Partial<Catalogue> => ({
  sharedSelectionEntries: [
    {
      id: 'squad',
      name: 'Squad',
      type: 'unit',
      costs: points(80),
      modifiers: [
        {
          type: 'set',
          field: PTS,
          value: 150,
          conditions: [
            { type: 'atLeast', value: 6, field: 'selections', scope: 'squad', childId: 'troopers', includeChildSelections: true },
          ],
        },
      ],
      selectionEntryGroups: [
        {
          id: 'troopers',
          name: 'Troopers',
          constraints: [{ id: 'min', type: 'min', value: 4, field: 'selections', scope: 'parent' }],
          selectionEntries: [{ id: 'trooper', name: 'Trooper', type: 'model' }],
        },
      ],
    },
  ],
})

const withTroopers = (count: number): Selection => ({
  id: 'squad',
  selections: [{ id: 'troopers', selections: [{ id: 'trooper', count }] }],
})

describe('a unit-wide limit on wargear its models each hold', () => {
  const catalogue: Partial<Catalogue> = {
    sharedSelectionEntries: [
      {
        id: 'squad',
        name: 'Squad',
        type: 'unit',
        selectionEntries: [
          {
            id: 'gunner',
            name: 'Gunner',
            type: 'model',
            selectionEntries: [
              {
                id: 'flamer',
                name: 'Flamer',
                type: 'upgrade',
                constraints: [
                  { id: 'flamer-max', type: 'max', value: 1, field: 'selections', scope: 'unit', includeChildSelections: true },
                ],
              },
            ],
          },
        ],
      },
    ],
  }

  it('counts the weapon once for each identical model holding it', () => {
    const result = evaluateOne({ id: 'squad', selections: [{ id: 'gunner', count: 2, selections: [{ id: 'flamer' }] }] }, catalogue)
    expect(result.errors.map((error) => error.message)).toEqual(['allows at most 1, has 2'])
  })
})

describe('a squad priced by its size', () => {
  it('keeps the base price below the threshold', () => {
    expect(evaluateOne(withTroopers(4), squad()).points).toBe(80)
  })

  it('takes the larger price once the group is big enough', () => {
    expect(evaluateOne(withTroopers(9), squad()).points).toBe(150)
  })

  it('counts the models inside a group rather than the group itself', () => {
    // A group is a container, not one selection. Counting it as one priced every
    // large squad as a small one.
    expect(evaluateOne(withTroopers(6), squad()).points).toBe(150)
  })
})

/**
 * The same squad, priced by a condition that counts `model` selections directly
 * under the unit — no group named, and no `includeChildSelections`. Most of the
 * real data is written this way.
 */
const squadCountingModels = (): Partial<Catalogue> => ({
  sharedSelectionEntries: [
    {
      id: 'squad',
      name: 'Squad',
      type: 'unit',
      costs: points(80),
      modifiers: [
        {
          type: 'set',
          field: PTS,
          value: 150,
          conditions: [{ type: 'atLeast', value: 6, field: 'selections', scope: 'squad', childId: 'model' }],
        },
      ],
      selectionEntryGroups: [{ id: 'troopers', name: 'Troopers', selectionEntries: [{ id: 'trooper', name: 'Trooper', type: 'model' }] }],
    },
  ],
})

describe('a group between a unit and its models', () => {
  it('does not hide them from a condition counting what is under the unit', () => {
    // A group organises the catalogue; it is not a level of nesting in a roster.
    // Treating it as one made every unit written this way look empty.
    expect(evaluateOne(withTroopers(6), squadCountingModels()).points).toBe(150)
  })

  it('still leaves a small squad at the base price', () => {
    expect(evaluateOne(withTroopers(3), squadCountingModels()).points).toBe(80)
  })
})

describe('per-model costs', () => {
  it('apply once per repeat of what they count', () => {
    const result = evaluateOne(withTroopers(6), {
      sharedSelectionEntries: [
        {
          id: 'squad',
          name: 'Squad',
          type: 'unit',
          costs: points(0),
          modifiers: [
            {
              type: 'increment',
              field: PTS,
              value: 10,
              repeats: [{ value: 2, repeats: 1, field: 'selections', scope: 'squad', childId: 'troopers', includeChildSelections: true }],
            },
          ],
          selectionEntryGroups: [
            { id: 'troopers', name: 'Troopers', selectionEntries: [{ id: 'trooper', name: 'Trooper', type: 'model' }] },
          ],
        },
      ],
    })
    expect(result.points).toBe(30)
  })
})

describe('gates', () => {
  it.each([
    { selected: ['alpha'], points: 100 },
    { selected: ['alpha', 'bravo'], points: 115 },
    { selected: ['alpha', 'bravo', 'charlie', 'delta'], points: 100 },
  ])('applies a count group within its minimum and maximum bounds for $selected', ({ selected, points: expected }) => {
    const options = ['alpha', 'bravo', 'charlie', 'delta']
    const result = evaluateOne(
      { id: 'tank', selections: selected.map((id) => ({ id })) },
      {
        sharedSelectionEntries: [
          {
            id: 'tank',
            name: 'Tank',
            type: 'unit',
            costs: points(100),
            modifiers: [
              {
                type: 'increment',
                field: PTS,
                value: 15,
                conditionGroups: [
                  {
                    type: 'count',
                    min: 2,
                    max: 3,
                    conditions: options.map((childId) => ({
                      type: 'atLeast',
                      value: 1,
                      field: 'selections',
                      scope: 'self',
                      childId,
                    })),
                  },
                ],
              },
            ],
            selectionEntries: options.map((id) => ({ id, name: id, type: 'upgrade' })),
          },
        ],
      },
    )

    expect({ points: result.points, unhandled: result.unhandled }).toEqual({ points: expected, unhandled: [] })
  })

  it('refuse a condition group whose contents were not understood', () => {
    // Failing closed matters: a gate the evaluator cannot read must not be able
    // to add points, which is what an empty `and` did when read as satisfied.
    const result = evaluateOne(
      { id: 'tank' },
      {
        sharedSelectionEntries: [
          {
            id: 'tank',
            name: 'Tank',
            type: 'unit',
            costs: points(100),
            modifiers: [{ type: 'increment', field: PTS, value: 15, conditionGroups: [{ type: 'and' }] }],
          },
        ],
      },
    )
    expect(result.points).toBe(100)
  })

  it('say so, rather than passing silently', () => {
    const result = evaluateOne(
      { id: 'tank' },
      {
        sharedSelectionEntries: [
          {
            id: 'tank',
            name: 'Tank',
            type: 'unit',
            costs: points(100),
            modifiers: [{ type: 'increment', field: PTS, value: 15, conditionGroups: [{ type: 'and' }] }],
          },
        ],
      },
    )
    expect(result.unhandled).toContain('condition group with nothing readable in it')
  })
})

describe('legality', () => {
  it('reports a group that is under its minimum', () => {
    const result = evaluateOne(withTroopers(2), squad())
    expect(result.errors).toEqual([{ entryId: 'troopers', entryName: 'Troopers', message: 'needs at least 4, has 2' }])
  })

  it('leaves a rule about who a character joins to the attachment check', () => {
    // Attachments live on saved picks, not in the selection tree, so counting them
    // here reads zero and called every such datasheet broken the moment it arrived.
    const result = evaluateOne(
      { id: 'judiciar' },
      {
        sharedSelectionEntries: [
          {
            id: 'judiciar',
            name: 'Judiciar',
            type: 'model',
            constraints: [{ id: 'joined', type: 'min', value: 1, field: 'associations', scope: 'self' }],
          },
        ],
      },
    )
    expect(result.errors).toEqual([])
  })

  it('accepts a group that meets its minimum', () => {
    expect(evaluateOne(withTroopers(4), squad()).errors).toEqual([])
  })

  it('reports a maximum that has been exceeded', () => {
    const result = evaluateOne(
      { id: 'squad', selections: [{ id: 'trooper', count: 4 }] },
      {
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
                constraints: [{ id: 'cap', type: 'max', value: 3, field: 'selections', scope: 'parent' }],
              },
            ],
          },
        ],
      },
    )
    expect(result.errors[0]?.message).toBe('allows at most 3, has 4')
  })

  it('keeps a non-shared maximum separate for each link to an entry', () => {
    const result = evaluateOne(
      {
        id: 'transport',
        selections: [{ id: 'wargear', selections: [{ id: 'hull-bolter' }, { id: 'pintle', selections: [{ id: 'pintle-bolter' }] }] }],
      },
      {
        sharedSelectionEntries: [
          {
            id: 'transport',
            name: 'Transport',
            type: 'model',
            selectionEntryGroups: [
              {
                id: 'wargear',
                name: 'Wargear',
                entryLinks: [{ id: 'hull-bolter', targetId: 'combi-bolter', type: 'selectionEntry' }],
                selectionEntryGroups: [
                  {
                    id: 'pintle',
                    name: 'Pintle weapon',
                    entryLinks: [{ id: 'pintle-bolter', targetId: 'combi-bolter', type: 'selectionEntry' }],
                  },
                ],
              },
            ],
          },
          {
            id: 'combi-bolter',
            name: 'Combi-bolter',
            type: 'upgrade',
            constraints: [{ id: 'per-link', type: 'max', value: 1, field: 'selections', scope: 'parent', shared: false }],
          },
        ],
      },
    )

    expect(result.errors).toEqual([])
  })

  it('treats a negative limit as no limit', () => {
    const result = evaluateOne(
      { id: 'squad', selections: [{ id: 'trooper', count: 99 }] },
      {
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
                constraints: [{ id: 'cap', type: 'max', value: -1, field: 'selections', scope: 'parent' }],
              },
            ],
          },
        ],
      },
    )
    expect(result.errors).toEqual([])
  })

  it('takes a limit raised by a modifier aimed at the constraint', () => {
    const result = evaluateOne(
      { id: 'squad', selections: [{ id: 'trooper', count: 4 }] },
      {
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
                constraints: [{ id: 'cap', type: 'max', value: 3, field: 'selections', scope: 'parent' }],
                modifiers: [{ type: 'set', field: 'cap', value: 6 }],
              },
            ],
          },
        ],
      },
    )
    expect(result.errors).toEqual([])
  })

  it('reports a conditional catalogue error modifier', () => {
    const result = evaluate(
      [{ id: 'farsight' }, { id: 'ethereal' }],
      indexOf({
        sharedSelectionEntries: [
          {
            id: 'farsight',
            name: 'Commander Farsight',
            type: 'model',
            modifiers: [
              {
                type: 'add',
                field: 'error',
                value: 'Cannot take Commander Farsight and an Ethereal in the same army.',
                conditions: [{ type: 'atLeast', value: 1, field: 'selections', scope: 'roster', childId: 'ethereal' }],
              },
            ],
          },
          { id: 'ethereal', name: 'Ethereal', type: 'model' },
        ],
      }),
    )
    expect(result.errors).toEqual([
      {
        entryId: 'farsight',
        entryName: 'Commander Farsight',
        message: 'Cannot take Commander Farsight and an Ethereal in the same army.',
      },
    ])
  })
})

describe('a surcharge that depends on the book the list is from', () => {
  const chapterSurcharge = (): Partial<Catalogue> => ({
    sharedSelectionEntries: [
      {
        id: 'captain',
        name: 'Captain',
        type: 'model',
        costs: points(75),
        modifiers: [
          {
            type: 'increment',
            field: PTS,
            value: 5,
            conditions: [{ type: 'instanceOf', value: 1, field: 'selections', scope: 'primary-catalogue', childId: 'cat' }],
          },
        ],
      },
    ],
  })

  it('applies in its own book', () => {
    const result = evaluate([{ id: 'captain' }], indexOf(chapterSurcharge()), { primaryCatalogueId: 'cat' })
    expect(result.points).toBe(80)
  })

  it('does not apply in another book', () => {
    const result = evaluate([{ id: 'captain' }], indexOf(chapterSurcharge()), { primaryCatalogueId: 'other' })
    expect(result.points).toBe(75)
  })

  it('says so when no book was named, rather than charging either way silently', () => {
    const result = evaluate([{ id: 'captain' }], indexOf(chapterSurcharge()))
    expect(result.unhandled).toContain('scope primary-catalogue without a catalogue to compare')
  })
})

describe('an unknown selection', () => {
  it('is named in the census rather than ignored', () => {
    expect(evaluateOne({ id: 'nonsense' }, {}).unhandled).toContain('unknown selection id nonsense')
  })
})

describe('a condition scoped to another known unit', () => {
  const resultWith = (scope: string, known: boolean) =>
    evaluateOne(
      { id: 'bladeguard', selections: [{ id: 'plasma' }] },
      {
        sharedSelectionEntries: [
          ...(known ? [{ id: scope, name: 'Other unit', type: 'unit' as const }] : []),
          {
            id: 'bladeguard',
            name: 'Bladeguard Veterans',
            type: 'unit',
            selectionEntries: [
              {
                id: 'plasma',
                name: 'Plasma pistol',
                type: 'upgrade',
                modifiers: [
                  {
                    type: 'add',
                    field: 'error',
                    value: 'Other-unit loadout error.',
                    conditions: [{ type: 'atLeast', value: 2, field: 'selections', scope, childId: 'plasma' }],
                  },
                ],
              },
            ],
          },
        ],
      },
    )

  it('fails closed without reporting an unsupported rule', () => {
    const result = resultWith('vanguard', true)

    expect({ errors: result.errors, unhandled: result.unhandled }).toEqual({ errors: [], unhandled: [] })
  })

  it('still reports a scope the catalogue never defines', () => {
    const result = resultWith('missing-unit', false)

    expect(result.unhandled).toContain('unresolved scope missing-unit')
  })
})

describe('keywords', () => {
  /** A cost that only applies inside a model carrying a category. */
  const catalogue = (): Partial<Catalogue> => ({
    sharedSelectionEntries: [
      {
        id: 'captain',
        name: 'Captain',
        type: 'model',
        costs: points(75),
        categoryLinks: [{ id: 'link', targetId: 'character' }],
        modifiers: [
          {
            type: 'increment',
            field: PTS,
            value: 10,
            conditions: [{ type: 'instanceOf', value: 1, field: 'selections', scope: 'roster', childId: 'character' }],
          },
        ],
      },
      { id: 'grunt', name: 'Grunt', type: 'model', costs: points(20) },
    ],
  })

  it('are matched through category links', () => {
    // "Is this a character" is written as a category test, not a name test.
    expect(evaluateOne({ id: 'captain' }, catalogue()).points).toBe(85)
  })

  it('do not match a selection that lacks them', () => {
    expect(evaluateOne({ id: 'grunt' }, catalogue()).points).toBe(20)
  })
})

describe('a keyword the data grants', () => {
  /**
   * The shape the Dark Angels book uses: a Terminator-armour character is DEATHWING
   * only when that book is the one the list is built from, written as a category the
   * entry gains rather than one it links.
   */
  const catalogue = (grant: Partial<Catalogue>['sharedSelectionEntries']): Partial<Catalogue> => ({
    categoryEntries: [{ id: 'deathwing', name: 'Deathwing' }],
    sharedSelectionEntries: grant,
  })

  const chaplain = (modifiers: Modifier[]): Partial<Catalogue>['sharedSelectionEntries'] => [
    {
      id: 'chaplain',
      name: 'Chaplain in Terminator Armour',
      type: 'model',
      costs: points(75),
      categoryLinks: [{ id: 'link', targetId: 'character' }],
      modifiers,
    },
    {
      id: 'assault',
      name: 'Deathwing Assault',
      type: 'upgrade',
      costs: points(15),
      modifiers: [
        {
          type: 'increment',
          field: PTS,
          value: 5,
          conditions: [{ type: 'instanceOf', value: 1, field: 'selections', scope: 'roster', childId: 'deathwing' }],
        },
      ],
    },
  ]

  const inItsOwnBook: Modifier[] = [
    {
      type: 'add',
      field: 'category',
      value: 'deathwing',
      conditions: [{ type: 'instanceOf', value: 1, field: 'selections', scope: 'primary-catalogue', childId: 'cat' }],
    },
  ]

  it('is carried in the book that grants it', () => {
    const index = indexOf(catalogue(chaplain(inItsOwnBook)))
    expect(keywordIds([{ id: 'chaplain' }], 0, index, { primaryCatalogueId: 'cat' })).toContain('deathwing')
  })

  it('is not carried in another book', () => {
    const index = indexOf(catalogue(chaplain(inItsOwnBook)))
    expect(keywordIds([{ id: 'chaplain' }], 0, index, { primaryCatalogueId: 'other' })).not.toContain('deathwing')
  })

  it('answers a condition that tests for it, which is what gates an enhancement', () => {
    const index = indexOf(catalogue(chaplain(inItsOwnBook)))
    const roster = [{ id: 'chaplain' }, { id: 'assault' }]
    expect(evaluate(roster, index, { primaryCatalogueId: 'cat' }).points).toBe(95)
    expect(evaluate(roster, index, { primaryCatalogueId: 'other' }).points).toBe(90)
  })

  it('reaches the selection the grant is aimed at rather than the one holding it', () => {
    const index = indexOf({
      categoryEntries: [{ id: 'deathwing', name: 'Deathwing' }],
      sharedSelectionEntries: [
        {
          id: 'squad',
          name: 'Terminator Squad',
          type: 'unit',
          selectionEntries: [
            {
              id: 'oath',
              name: 'Oath',
              type: 'upgrade',
              modifiers: [{ type: 'add', field: 'category', value: 'deathwing', scope: 'parent' }],
            },
          ],
        },
      ],
    })
    expect(keywordIds([{ id: 'squad', selections: [{ id: 'oath' }] }], 0, index)).toContain('deathwing')
    expect(keywordIds([{ id: 'squad' }], 0, index)).not.toContain('deathwing')
  })

  it("gives the unit a keyword its own entry grants to its group, as 'This unit has Mobile' reads", () => {
    const index = indexOf({
      categoryEntries: [{ id: 'mobile', name: 'Mobile' }],
      sharedSelectionEntries: [
        {
          id: 'khan',
          name: 'Suboden Khan',
          type: 'model',
          modifiers: [{ type: 'add', field: 'category', value: 'mobile', affects: 'group' }],
        },
      ],
    })
    expect({ keywords: keywordIds([{ id: 'khan' }], 0, index), unhandled: evaluate([{ id: 'khan' }], index).unhandled }).toEqual({
      keywords: ['mobile'],
      unhandled: [],
    })
  })

  describe('a keyword wargear grants to its group', () => {
    const relic = {
      id: 'relic',
      name: 'Relic',
      type: 'upgrade' as const,
      modifiers: [{ type: 'add' as const, field: 'category', value: 'font', affects: 'group', scope: 'parent' }],
    }
    const index = indexOf({
      categoryEntries: [{ id: 'font', name: 'Font' }],
      sharedSelectionEntries: [
        { id: 'lord', name: 'Lord', type: 'model', selectionEntries: [relic] },
        {
          id: 'retinue',
          name: 'Retinue',
          type: 'unit',
          selectionEntries: [{ id: 'champion', name: 'Champion', type: 'model', selectionEntries: [relic] }],
        },
      ],
    })

    it('goes to the bearer when the bearer is the unit', () => {
      expect(keywordIds([{ id: 'lord', selections: [{ id: 'relic' }] }], 0, index)).toEqual(['font'])
    })

    it('names its source and keyword when it lands below the unit', () => {
      expect(evaluate([{ id: 'retinue', selections: [{ id: 'champion', selections: [{ id: 'relic' }] }] }], index).unhandled).toEqual([
        'Relic: cannot tell which units gain Font',
      ])
    })
  })

  describe('of a unit whose models carry different keywords', () => {
    const index = indexOf({
      categoryEntries: [
        { id: 'character', name: 'Character' },
        { id: 'infantry', name: 'Infantry' },
      ],
      sharedSelectionEntries: [
        {
          id: 'grimaldus-unit',
          name: 'Chaplain Grimaldus',
          type: 'unit',
          categoryLinks: [{ id: 'unit-infantry', targetId: 'infantry', name: 'Infantry' }],
          selectionEntries: [
            {
              id: 'grimaldus',
              name: 'Chaplain Grimaldus',
              type: 'model',
              categoryLinks: [{ id: 'model-character', targetId: 'character', name: 'Character' }],
            },
            { id: 'servitor', name: 'Cenobyte Servitor', type: 'model' },
          ],
        },
      ],
    })

    it('include every keyword of its models', () => {
      expect(keywordIds([{ id: 'grimaldus-unit', selections: [{ id: 'grimaldus' }, { id: 'servitor' }] }], 0, index)).toEqual([
        'infantry',
        'character',
      ])
    })

    it('exclude the keywords of a model it does not field', () => {
      expect(keywordIds([{ id: 'grimaldus-unit', selections: [{ id: 'servitor' }] }], 0, index)).toEqual(['infantry'])
    })
  })

  it('can be withdrawn, and the withdrawal is what the list carries', () => {
    const index = indexOf({
      categoryEntries: [{ id: 'battleline', name: 'Battleline' }],
      sharedSelectionEntries: [
        {
          id: 'squad',
          name: 'Squad',
          type: 'unit',
          categoryLinks: [{ id: 'link', targetId: 'battleline', name: 'Battleline' }],
          modifiers: [{ type: 'remove', field: 'category', value: 'battleline' }],
        },
      ],
    })
    expect(keywordIds([{ id: 'squad' }], 0, index)).not.toContain('battleline')
  })

  const shelvedSquad = (type: 'set-primary' | 'unset-primary') =>
    indexOf({
      categoryEntries: [
        { id: 'battleline', name: 'Battleline' },
        { id: 'infantry', name: 'Infantry' },
      ],
      sharedSelectionEntries: [
        {
          id: 'squad',
          name: 'Squad',
          type: 'unit',
          categoryLinks: [{ id: 'link', targetId: 'infantry', name: 'Infantry', primary: true }],
          modifiers: [{ type, field: 'category', value: type === 'set-primary' ? 'battleline' : 'infantry' }],
        },
      ],
    })

  it('is granted by set-primary, as Bridgehead Strike makes Tempestus Scions Battleline', () => {
    expect(keywordIds([{ id: 'squad' }], 0, shelvedSquad('set-primary'))).toContain('battleline')
  })

  it('shelves a selection under the keyword set-primary names', () => {
    expect(keywordsBySelection([{ id: 'squad' }], shelvedSquad('set-primary'))[0]?.primaries).toEqual(['battleline'])
  })

  it('stays with a selection that unset-primary only unshelves', () => {
    expect(keywordIds([{ id: 'squad' }], 0, shelvedSquad('unset-primary'))).toContain('infantry')
  })

  it.each(['set-primary', 'unset-primary'] as const)('recognises %s as a keyword rule this evaluator acts on', (type) => {
    const index = indexOf({
      categoryEntries: [{ id: 'deathwing', name: 'Deathwing' }],
      sharedSelectionEntries: [
        {
          id: 'squad',
          name: 'Squad',
          type: 'unit',
          costs: points(40),
          modifiers: [{ type, field: 'category', value: 'deathwing' }],
          constraints: [{ id: 'cap', type: 'max', value: 1, field: 'selections', scope: 'roster' }],
        },
      ],
    })
    expect(evaluate([{ id: 'squad' }], index).unhandled).toEqual([])
  })

  it('is withdrawn when the same entry writes the withdrawal last', () => {
    // Saint Potentia's shape: one entry both grants a keyword and takes it away, and
    // which one wins is the order the data writes them in.
    const index = indexOf({
      categoryEntries: [{ id: 'saint', name: 'Saint Potentia' }],
      sharedSelectionEntries: [
        {
          id: 'canoness',
          name: 'Canoness',
          type: 'model',
          modifiers: [
            { type: 'add', field: 'category', value: 'saint' },
            { type: 'remove', field: 'category', value: 'saint' },
          ],
        },
      ],
    })
    expect(keywordIds([{ id: 'canoness' }], 0, index)).not.toContain('saint')
  })

  it('is read from the written links and never from another grant', () => {
    /**
     * A chain of three: `deathwing` is written down, `ravenwing` is granted off it, and
     * `wulfen` is granted off `ravenwing`. Only the first link in that chain is a fact
     * the data states, so only the first grant lands. Reading a grant off another grant
     * would hand `wulfen` to whichever unit the walk reached second, which is why the
     * answer is asserted in both orders.
     */
    const grant = (id: string, keyword: string, from: string) => ({
      id,
      name: id,
      type: 'unit' as const,
      modifiers: [
        {
          type: 'add' as const,
          field: 'category',
          value: keyword,
          conditions: [{ type: 'instanceOf' as const, value: 1, field: 'selections', scope: 'roster', childId: from }],
        },
      ],
    })
    const index = indexOf({
      categoryEntries: [
        { id: 'deathwing', name: 'Deathwing' },
        { id: 'ravenwing', name: 'Ravenwing' },
        { id: 'wulfen', name: 'Wulfen' },
      ],
      sharedSelectionEntries: [
        { id: 'seed', name: 'Seed', type: 'unit', categoryLinks: [{ id: 'link', targetId: 'deathwing' }] },
        grant('rider', 'ravenwing', 'deathwing'),
        grant('howler', 'wulfen', 'ravenwing'),
      ],
    })
    const inOrder = [{ id: 'seed' }, { id: 'rider' }, { id: 'howler' }]
    const reversed = [{ id: 'seed' }, { id: 'howler' }, { id: 'rider' }]
    expect(keywordIds(inOrder, 1, index)).toContain('ravenwing')
    expect(keywordIds(inOrder, 2, index)).not.toContain('wulfen')
    expect(keywordIds(reversed, 1, index)).not.toContain('wulfen')
  })
})

describe('a second copy of the same unit', () => {
  /**
   * The real shape of eleventh edition's escalating unit costs: a surcharge gated on
   * there being one of these already in the list, expressed as a local condition
   * group counting selections that come *before* this one.
   */
  const catalogue = (): Partial<Catalogue> => ({
    sharedSelectionEntries: [
      {
        id: 'tank',
        name: 'Tank',
        type: 'unit',
        costs: points(220),
        modifiers: [
          {
            type: 'increment',
            field: PTS,
            value: 20,
            conditionGroups: [
              {
                type: 'and',
                localConditionGroups: [
                  {
                    type: 'atLeast',
                    value: 1,
                    field: 'selections',
                    scope: 'roster',
                    includeChildSelections: true,
                    conditions: [
                      { type: 'before', value: 1, field: 'selections', scope: 'self', childId: 'any' },
                      { type: 'instanceOf', value: 1, field: 'selections', scope: 'self', childId: 'tank' },
                    ],
                  },
                ],
              },
            ],
          },
        ],
        categoryLinks: [{ id: 'link', targetId: 'tank' }],
      },
    ],
  })

  it('leaves the first at its base price', () => {
    expect(evaluate([{ id: 'tank' }], indexOf(catalogue())).points).toBe(220)
  })

  it('charges the surcharge on the second and not the first', () => {
    // 220 + 240: the second copy is dearer because one came before it.
    expect(evaluate([{ id: 'tank' }, { id: 'tank' }], indexOf(catalogue())).points).toBe(460)
  })

  it('charges it on every copy after the first', () => {
    expect(evaluate([{ id: 'tank' }, { id: 'tank' }, { id: 'tank' }], indexOf(catalogue())).points).toBe(700)
  })

  it('counts earlier top-level units when the parent scope includes child forces', () => {
    const current = catalogue()
    const tank = current.sharedSelectionEntries?.[0]
    const modifier = tank?.modifiers?.[0]
    const local = modifier?.conditionGroups?.[0]?.localConditionGroups?.[0]
    if (!local) throw new Error('expected the escalating cost fixture')
    local.scope = 'parent'
    local.includeChildForces = true
    local.value = 2

    const result = evaluate([{ id: 'tank' }, { id: 'tank' }, { id: 'tank' }], indexOf(current))
    expect({ points: result.points, selectionPoints: result.selectionPoints }).toEqual({ points: 680, selectionPoints: [[220, 220, 240]] })
  })
})

describe("the roster's force", () => {
  /** Campaign content is gated on the roster being a Crusade force, and it is not. */
  const catalogue = (): Partial<Catalogue> => ({
    sharedSelectionEntries: [
      {
        id: 'tank',
        name: 'Tank',
        type: 'unit',
        costs: points(100),
        constraints: [{ id: 'per-force', type: 'max', value: 1, field: 'selections', scope: 'force', includeChildSelections: true }],
        modifiers: [
          {
            type: 'increment',
            field: PTS,
            value: 25,
            conditions: [{ type: 'atLeast', value: 1, field: 'forces', scope: 'roster', childId: 'crusade-force' }],
          },
        ],
      },
    ],
  })

  it('is the Army Roster, so campaign-only cost does not apply', () => {
    expect(evaluate([{ id: 'tank' }], indexOf(catalogue())).points).toBe(100)
  })

  it('answers a count of forces rather than shrugging', () => {
    expect(evaluate([{ id: 'tank' }], indexOf(catalogue())).unhandled).not.toContain('field forces')
  })

  it('is what a force-scoped limit counts within', () => {
    const result = evaluate([{ id: 'tank' }, { id: 'tank' }], indexOf(catalogue()))
    expect(result.errors[0]?.message).toBe('allows at most 1, has 2')
  })

  it('is transparent when counting selections, so nothing else sees a new layer', () => {
    const squadded = evaluateOne(withTroopers(6), squadCountingModels())
    expect(squadded.points).toBe(150)
  })
})

describe('the limit on how many of a datasheet a roster may hold', () => {
  const alliedIndex = () =>
    indexOf({
      categoryEntries: [
        {
          id: 'allies',
          name: 'Allied units',
          constraints: [{ id: 'allied-max', type: 'max', value: 0, field: 'selections', scope: 'roster', includeChildSelections: true }],
          modifiers: [
            {
              field: 'allied-max',
              type: 'increment',
              value: 1,
              repeats: [{ childId: 'line', field: 'selections', scope: 'roster', includeChildSelections: true, value: 1, repeats: 1 }],
            },
          ],
        },
      ],
      sharedSelectionEntries: [
        { id: 'line', name: 'Line troops', type: 'unit' },
        ...['beast', 'hero'].map((id) => ({
          id,
          name: id,
          type: 'unit' as const,
          categoryLinks: [{ id: `${id}-ally`, targetId: 'allies' }],
        })),
      ],
    })

  it('unlocks an allied datasheet when its prerequisite is added', () => {
    const index = alliedIndex()
    expect(rosterLimit(index.definitions.get('beast')!, index, { roster: [{ id: 'line' }] })).toBe(1)
  })

  it('names what raises the cap, so a player can be told what to add', () => {
    const index = alliedIndex()
    expect(rosterAllowance(index.definitions.get('beast')!, index).unlockedBy).toBe('Line troops')
  })

  it('deducts other datasheets sharing the same roster cap', () => {
    const index = alliedIndex()
    expect(rosterLimit(index.definitions.get('beast')!, index, { roster: [{ id: 'line' }, { id: 'hero' }] })).toBe(0)
  })

  it('retains the total copy limit when the roster already holds that datasheet', () => {
    const index = alliedIndex()
    expect(rosterLimit(index.definitions.get('beast')!, index, { roster: [{ id: 'line' }, { id: 'beast' }] })).toBe(1)
  })

  it('is the roster-scoped maximum the data states', () => {
    const index = indexOf({
      sharedSelectionEntries: [
        {
          id: 'lord',
          name: 'Lord',
          type: 'model',
          constraints: [{ id: 'lord-max', type: 'max', value: 3, field: 'selections', scope: 'roster', includeChildSelections: true }],
        },
      ],
    })
    expect(rosterLimit(index.definitions.get('lord')!, index)).toBe(3)
  })

  it('is null when nothing in the data limits it', () => {
    const index = indexOf({ sharedSelectionEntries: [{ id: 'grunt', name: 'Grunt', type: 'unit' }] })
    expect(rosterLimit(index.definitions.get('grunt')!, index)).toBeNull()
  })

  const parentCapped = () =>
    indexOf({
      sharedSelectionEntries: [
        {
          id: 'hero',
          name: 'Hero',
          type: 'model',
          constraints: [{ id: 'hero-max', type: 'max', value: 1, field: 'selections', scope: 'parent', shared: true }],
        },
      ],
    })

  it('reads a datasheet’s own parent-scoped maximum as a cap on the force holding it', () => {
    const index = parentCapped()
    expect(rosterLimit(index.definitions.get('hero')!, index, { roster: [{ id: 'hero' }] })).toBe(1)
  })

  it('refuses a force exceeding a datasheet’s own parent-scoped maximum', () => {
    expect(evaluate([{ id: 'hero' }, { id: 'hero' }], parentCapped()).errors.map((error) => error.message)).toContain(
      'allows at most 1, has 2',
    )
  })

  it('follows a modifier that multiplies it, as Bridgehead Strike doubles Tempestus Scions', () => {
    const index = indexOf({
      sharedSelectionEntries: [
        {
          id: 'scions',
          name: 'Scions',
          type: 'unit',
          constraints: [{ id: 'scions-max', type: 'max', value: 3, field: 'selections', scope: 'roster', includeChildSelections: true }],
          modifiers: [
            {
              type: 'multiply',
              field: 'scions-max',
              value: 2,
              conditions: [{ type: 'atLeast', value: 1, field: 'selections', scope: 'roster', childId: 'bridgehead', shared: true }],
            },
          ],
        },
        { id: 'bridgehead', name: 'Bridgehead Strike', type: 'upgrade' },
      ],
    })
    expect(rosterLimit(index.definitions.get('scions')!, index, { roster: [{ id: 'bridgehead' }] })).toBe(6)
  })

  it('follows a modifier that lowers it for a smaller game', () => {
    const index = indexOf({
      sharedSelectionEntries: [
        {
          id: 'lord',
          name: 'Lord',
          type: 'model',
          constraints: [{ id: 'lord-max', type: 'max', value: 3, field: 'selections', scope: 'roster', includeChildSelections: true }],
          modifiers: [
            {
              type: 'set',
              field: 'lord-max',
              value: 2,
              conditions: [{ type: 'atLeast', value: 1, field: 'selections', scope: 'roster', childId: 'small-game', shared: true }],
            },
          ],
        },
        { id: 'small-game', name: 'Incursion', type: 'upgrade' },
      ],
    })
    expect(rosterLimit(index.definitions.get('lord')!, index, { roster: [{ id: 'small-game' }] })).toBe(2)
  })

  it('follows the battle size the force is being built at', () => {
    const index = indexOf({
      sharedSelectionEntries: [
        {
          id: 'lord',
          name: 'Lord',
          type: 'model',
          constraints: [{ id: 'lord-max', type: 'max', value: 3, field: 'selections', scope: 'force', includeChildSelections: true }],
          modifiers: [
            {
              type: 'set',
              field: 'lord-max',
              value: 2,
              conditions: [{ type: 'atLeast', value: 1, field: 'selections', scope: 'force', childId: 'incursion', shared: true }],
            },
          ],
        },
      ],
    })
    const at = (limit: number) => {
      const size = battleSizeSelection(index, limit)
      return rosterLimit(index.definitions.get('lord')!, index, { mustering: true, roster: size ? [size] : [] })
    }
    expect([at(1_000), at(2_000)]).toEqual([2, 3])
  })

  it('ignores a maximum about something other than how many are taken', () => {
    const index = indexOf({
      sharedSelectionEntries: [
        {
          id: 'lord',
          name: 'Lord',
          type: 'model',
          constraints: [{ id: 'lord-pts', type: 'max', value: 500, field: 'cost-pts', scope: 'roster' }],
        },
      ],
    })
    expect(rosterLimit(index.definitions.get('lord')!, index)).toBeNull()
  })
})

describe('the enhancements an army may hold', () => {
  const index = indexOf({})
  const at = (limit: number | null) => {
    const size = battleSizeSelection(index, limit)
    return enhancementLimit(index, [size ? [size] : []], { mustering: true })
  }

  it('is the number the battle size states', () => {
    expect([at(1_000), at(2_000)]).toEqual([2, 4])
  })

  it('is the larger game’s number when the force names no battle size', () => {
    expect(at(null)).toBe(4)
  })

  it('is nothing when the game system states no limit', () => {
    const bare = buildIndex(
      [{ gameSystem: { id: 'gs', name: 'Test', costTypes: [{ id: PTS, name: 'pts' }], forceEntries: [{ id: 'army-roster' }] } }],
      'test-revision',
    )
    expect(enhancementLimit(bare, [[]])).toBeNull()
  })
})

describe('the battle size a force is built at', () => {
  const index = indexOf({})

  it('is the game system entry printing that points limit', () => {
    expect(battleSizeSelection(index, 1_000)).toEqual({ id: 'incursion' })
  })

  it('is nothing when the game system offers no battle size of that size', () => {
    expect(battleSizeSelection(index, 600)).toBeNull()
  })

  it('is nothing when the roster states no size at all', () => {
    expect(battleSizeSelection(index, null)).toBeNull()
  })
})

const cappedBook = (max: number) => ({
  categoryEntries: [
    {
      id: 'cat-immortals',
      name: 'Immortals',
      constraints: [{ id: 'imm-max', type: 'max' as const, value: max, field: 'selections', scope: 'force' }],
    },
  ],
  sharedSelectionEntries: [
    {
      id: 'immortals',
      name: 'Immortals',
      type: 'unit' as const,
      categoryLinks: [{ id: 'l', targetId: 'cat-immortals', name: 'Immortals' }],
    },
  ],
})

describe('a pick VS Data checks and prices', () => {
  const short = withTroopers(2)

  it('reports none of its limits', () => {
    expect(evaluateForces([[short]], indexOf(squad()), {}, { checked: new Set([short]), priced: new Set() }).errors).toEqual([])
  })

  it('costs no points', () => {
    expect(evaluateForces([[short]], indexOf(squad()), {}, { checked: new Set([short]), priced: new Set([short]) }).points).toBe(0)
  })

  it('keeps its catalogue points where VS Data leaves it unpriced', () => {
    expect(evaluateForces([[short]], indexOf(squad()), {}, { checked: new Set([short]), priced: new Set() }).points).toBe(80)
  })

  it('still counts towards a limit another pick reports', () => {
    const vs = { id: 'immortals' }
    expect(
      evaluateForces([[vs, { id: 'immortals' }]], indexOf(cappedBook(1)), {}, { checked: new Set([vs]), priced: new Set() }).errors,
    ).toEqual([{ entryId: 'cat-immortals', entryName: 'Immortals', message: 'allows at most 1, has 2', limit: { max: 1, measured: 2 } }])
  })

  it('keeps its own roster limits in a list VS Data cannot place', () => {
    const vs = { id: 'immortals' }
    const other = { id: 'immortals' }
    expect(
      evaluateForces(
        [[vs, other]],
        indexOf(cappedBook(1)),
        {},
        { checked: new Set([vs, other]), priced: new Set(), ownLimits: new Set([vs, other]) },
      ).errors,
    ).toHaveLength(2)
  })
})

describe('a limit written on the datasheet’s own category', () => {
  it('is the limit, because that is where the data puts it', () => {
    const index = indexOf(cappedBook(6))
    expect(rosterLimit(index.definitions.get('immortals')!, index)).toBe(6)
  })

  it('applies independently to each force', () => {
    const index = indexOf(cappedBook(1))
    expect(evaluateForces([[{ id: 'immortals' }], [{ id: 'immortals' }]], index).errors).toEqual([])
  })

  it('marks excess copies as illegal', () => {
    const index = indexOf(cappedBook(1))
    expect(evaluateForces([[{ id: 'immortals' }, { id: 'immortals' }]], index).errors).toEqual([
      { entryId: 'cat-immortals', entryName: 'Immortals', message: 'allows at most 1, has 2', limit: { max: 1, measured: 2 } },
      { entryId: 'cat-immortals', entryName: 'Immortals', message: 'allows at most 1, has 2', limit: { max: 1, measured: 2 } },
    ])
  })

  it('is ignored when it says there is no cap', () => {
    const index = indexOf(cappedBook(-1))
    expect(rosterLimit(index.definitions.get('immortals')!, index)).toBeNull()
  })

  it('yields to a stricter limit on the entry itself', () => {
    const index = indexOf({
      ...cappedBook(6),
      sharedSelectionEntries: [
        {
          id: 'immortals',
          name: 'Immortals',
          type: 'unit',
          categoryLinks: [{ id: 'l', targetId: 'cat-immortals', name: 'Immortals' }],
          constraints: [{ id: 'own-max', type: 'max', value: 2, field: 'selections', scope: 'roster' }],
        },
      ],
    })
    expect(rosterLimit(index.definitions.get('immortals')!, index)).toBe(2)
  })
})

describe('a choice the datasheet offers only while an army is being mustered', () => {
  /** A Mark of Chaos: hidden outside an army roster, and compulsory inside one. */
  const marked = (): Partial<Catalogue> => ({
    sharedSelectionEntryGroups: [
      {
        id: 'mark',
        name: 'Mark of Chaos',
        constraints: [
          { id: 'mark-min', type: 'min', value: 0, field: 'selections', scope: 'parent' },
          { id: 'mark-max', type: 'max', value: 1, field: 'selections', scope: 'parent' },
        ],
        modifiers: [
          {
            type: 'set',
            field: 'hidden',
            value: true,
            conditions: [{ type: 'instanceOf', value: 1, field: 'selections', scope: 'force', childId: 'army-roster' }],
          },
          {
            type: 'set',
            field: 'mark-min',
            value: 1,
            conditions: [{ type: 'instanceOf', value: 1, field: 'selections', scope: 'force', childId: 'army-roster' }],
          },
        ],
        selectionEntries: [
          { id: 'khorne', name: 'Khorne', type: 'upgrade' },
          { id: 'nurgle', name: 'Nurgle', type: 'upgrade' },
        ],
      },
    ],
  })

  it('reads its force while an army is mustered, rather than answering as though there were none', () => {
    const index = indexOf(marked())
    expect(hiddenByRules(index.definitions.get('mark')!, index, { mustering: true })).toBe(true)
  })

  it('takes the minimum that mustering imposes on it', () => {
    const index = indexOf(marked())
    expect(selectionCountBounds(index.definitions.get('mark')!, index, { mustering: true }).minimum).toBe(1)
  })

  it('stays on the datasheet being read, which is not an army', () => {
    const index = indexOf(marked())
    expect(hiddenByRules(index.definitions.get('mark')!, index)).toBe(false)
  })
})
