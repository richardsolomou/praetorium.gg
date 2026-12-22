import { expect, it } from 'vitest'
import type { FixtureEntry as SelectionEntry } from './catalogue.fixtures'
import { applyOptimizedLoadout } from '../core/combatLoadouts'
import { bookOf } from './catalogue.fixtures'
import { combatLoadoutSpace, loadoutStates, withoutEmptyEntries } from '../shared/combatLoadouts'
import { vsRosterData } from '../shared/vsDataLegality'

function unit(id: string, name: string, kind?: 'Leader' | 'Support'): SelectionEntry {
  return {
    id,
    name,
    type: 'model',
    profiles: [
      {
        id: `${id}-stats`,
        name,
        typeName: 'Unit',
        characteristics: Object.entries({ T: '4', Sv: '3+', W: '2' }).map(([stat, $text]) => ({ name: stat, $text })),
      },
      ...(kind
        ? [
            {
              id: `${id}-attachment`,
              name: kind,
              typeName: 'Abilities',
              characteristics: [{ name: 'Description', $text: 'This model can be attached to the following units:\n■ Squad' }],
            },
          ]
        : []),
      ...(kind === 'Leader'
        ? [
            {
              id: `${id}-accuracy`,
              name: 'Accuracy',
              typeName: 'Abilities',
              characteristics: [
                {
                  name: 'Description',
                  $text: 'While this model is leading a unit, each time a model in that unit makes an attack, re-roll a Hit roll of 1.',
                },
              ],
            },
          ]
        : []),
    ],
    selectionEntryGroups: [
      {
        id: `${id}-weapons`,
        name: 'Weapons',
        defaultSelectionEntryId: `${id}-weak`,
        constraints: [
          { id: `${id}-min`, type: 'min', field: 'selections', scope: 'parent', value: 1 },
          { id: `${id}-max`, type: 'max', field: 'selections', scope: 'parent', value: 1 },
        ],
        selectionEntries: ['weak', 'strong'].map((weapon, index) => ({
          id: `${id}-${weapon}`,
          name: `${name} ${weapon}`,
          type: 'upgrade',
          profiles: [
            {
              id: `${id}-${weapon}-profile`,
              name: `${name} ${weapon}`,
              typeName: 'Ranged Weapons',
              characteristics: Object.entries({ Range: '24"', A: '1', BS: '2+', S: '4', AP: '0', D: String(index + 1) }).map(
                ([stat, $text]) => ({ name: stat, $text }),
              ),
            },
          ],
        })),
      },
    ],
  }
}
const request = {
  catalogueId: 'cat',
  detachmentIds: [],
  pickIndex: 0,
  picks: [{ entryId: 'squad' }, { entryId: 'leader', attachedTo: 0 }, { entryId: 'support', attachedTo: 0 }, { entryId: 'other' }],
}

it('leaves unrelated units and attachment identities unchanged when applying a result', () => {
  const picks = request.picks.map((pick, key) => ({ ...pick, key }))
  const changed = applyOptimizedLoadout(picks, [
    { pickIndex: 1, pick: { entryId: 'leader', choices: { 'leader-weapons': 'leader-strong' } } },
  ])
  expect(changed).toEqual([
    picks[0],
    { ...picks[1], choices: { 'leader-weapons': 'leader-strong' }, spreads: undefined },
    picks[2],
    picks[3],
  ])
})

it('keeps the size a loadout was scored at when its pick named none', () => {
  // Spreads on a pick without a size grow the unit by the models they hold, so the size must come back with them.
  const [applied] = applyOptimizedLoadout(
    [{ entryId: 'gunners' }],
    [{ pickIndex: 0, pick: { entryId: 'gunners', models: 5, spreads: { 'gunner-models': { gunner: 1, specialist: 4 } } } }],
  )
  expect(applied).toMatchObject({ models: 5, spreads: { 'gunner-models': { gunner: 1, specialist: 4 } } })
})

// The catalogue lets no Squad take its strong weapon. The search still offers it, so only its legality check rules it out.
const limitedSquad = unit('squad', 'Squad')
limitedSquad.selectionEntryGroups![0]!.selectionEntries![1]!.constraints = [
  { id: 'squad-strong-limit', type: 'max', field: 'selections', scope: 'parent', value: 0 },
]

it('counts the ways a squad can split a weapon choice among its models', () => {
  const option = (id: string, count: number, max: number) => ({ id, count, min: 0, max, mutableMin: false })
  const split = {
    key: 'split',
    name: 'Special weapons',
    room: 3,
    uniform: false,
    optional: true,
    options: [option('a', 0, 2), option('b', 0, 3)],
  }
  // Totals of 0 to 3 with at most 2 of a: 1 + 2 + 3 + 3.
  expect(loadoutStates([split as never])).toBe(9)
})

it('keys a trimmed request’s loadout as the same state as one requested exactly', () => {
  const weapon = (id: string, count: number) => ({ id, count })
  const trimmed = { id: 'squad', count: 1, selections: [{ id: 'model', count: 5, selections: [weapon('bolter', 5), weapon('melta', 0)] }] }
  expect(withoutEmptyEntries(trimmed)).toEqual({
    id: 'squad',
    count: 1,
    selections: [{ id: 'model', count: 5, selections: [weapon('bolter', 5)] }],
  })
})

const vsRecord = (name: string, data: Record<string, unknown>) => ({ name, data: { formatVersion: 2, ...data } })
// The squad as VS Data fields it: its one model carries the weak weapon, and an option swaps it for the strong one. The
// pair's two models may each swap a blade for an axe, all of them or none.
const pair: SelectionEntry = {
  id: 'pair',
  name: 'Pair',
  type: 'unit',
  profiles: [
    {
      id: 'pair-stats',
      name: 'Pair',
      typeName: 'Unit',
      characteristics: Object.entries({ T: '4', Sv: '3+', W: '2' }).map(([stat, $text]) => ({ name: stat, $text })),
    },
  ],
  selectionEntries: [
    {
      id: 'pair-model',
      name: 'Pair',
      type: 'model',
      constraints: [
        { id: 'pair-min', type: 'min', field: 'selections', scope: 'parent', value: 2 },
        { id: 'pair-max', type: 'max', field: 'selections', scope: 'parent', value: 2 },
      ],
    },
  ],
}
const vsBook = {
  ...bookOf({ selectionEntries: [unit('squad', 'Squad'), pair] }),
  vsRoster: vsRosterData(
    {
      release: 'test',
      rulesVersion: { edition: '11th', update: 'test' },
      unavailable: [],
      points: [],
      definitions: {
        faction: { host: vsRecord('Host', {}) },
        detachment: { 'host.guard': vsRecord('Guard', { faction: 'host' }) },
        unit: {
          'host.squad': vsRecord('Squad', { faction: 'host', keywords: [], sizes: [1] }),
          'host.pair': vsRecord('Pair', { faction: 'host', keywords: [], sizes: [2] }),
        },
        model: {
          'host.squad.model': vsRecord('Squad', { unit: 'host.squad', min: 1, max: 1, wargear: { 'host.squad.weak': 1 } }),
          'host.pair.model': vsRecord('Pair', { unit: 'host.pair', min: 2, max: 2, wargear: { 'host.pair.blade': 1 } }),
        },
        'roster-option': {
          'host.squad.weapon': vsRecord('Weapon', {
            unit: 'host.squad',
            carrier: 'host.squad.model',
            per: 'carrier',
            choose: { min: 0, max: 1 },
            replaces: { 'host.squad.weak': 1 },
            choices: ['host.squad.strong'],
          }),
          'host.pair.weapon': vsRecord('Weapon', {
            unit: 'host.pair',
            carrier: 'host.pair.model',
            per: 'carrier',
            choose: { min: 0, max: 1 },
            uniform: true,
            replaces: { 'host.pair.blade': 1 },
            choices: ['host.pair.axe'],
          }),
        },
        wargear: {
          'host.squad.weak': vsRecord('Squad weak', {}),
          'host.squad.strong': vsRecord('Squad strong', {}),
          'host.pair.blade': vsRecord('Pair blade', {}),
          'host.pair.axe': vsRecord('Pair axe', {}),
        },
      },
    },
    { books: { cat: 'host' }, detachments: {}, units: { squad: 'host.squad', pair: 'host.pair' }, enhancements: {} },
    null,
    (id) => ({ squad: 'Squad', pair: 'Pair' })[id],
  ),
}
const vsRequest = { catalogueId: 'cat', detachmentIds: [], pickIndex: 0, picks: [{ entryId: 'squad', vs: { models: {}, options: {} } }] }

it('keeps the VS Data loadout an optimised VS pick holds', () => {
  const best = { ...vsRequest.picks[0]!, vs: { models: {}, options: { 'host.squad.weapon': { 'host.squad.strong': 1 } } } }
  expect(applyOptimizedLoadout(vsRequest.picks, [{ pickIndex: 0, pick: best }])[0]!.vs).toEqual(best.vs)
})

it('fields each of a VS pick’s weapon options with what VS Data fields for it', () => {
  const strong = combatLoadoutSpace(vsBook, vsRequest)
    ?.choices.flat()
    .find((option) => option.entry === 'host.squad.strong')
  expect(strong?.carriers.flatMap((carrier) => carrier.weapons.map((weapon) => weapon.name))).toEqual(['Squad strong'])
})
