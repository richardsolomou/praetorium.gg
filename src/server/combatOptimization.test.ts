import { expect, it } from 'vitest'
import { applyOptimizedLoadout } from '../core/combatLoadouts'
import { bookOf, testVsRoster } from './catalogue.fixtures'
import { combatLoadoutSpace, loadoutStates } from '../shared/combatLoadouts'
import { record } from '../core/vsRecord.fixtures'

it('leaves unrelated units and attachment identities unchanged when applying a result', () => {
  const picks = [
    { entryId: 'squad', key: 0 },
    { entryId: 'leader', attachedTo: 0, key: 1 },
    { entryId: 'support', attachedTo: 0, key: 2 },
    { entryId: 'other', key: 3 },
  ]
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

// The squad as VS Data fields it: its one model carries the weak weapon, and an option swaps it for the strong one. The
// pair's two models may each swap a blade for an axe, all of them or none.
const vsBook = {
  ...bookOf({
    selectionEntries: [
      { id: 'squad', name: 'Squad', type: 'model' },
      { id: 'pair', name: 'Pair', type: 'unit' },
    ],
  }),
  vsRoster: testVsRoster(
    {
      definitions: {
        faction: { host: record('Host', {}) },
        detachment: { 'host.guard': record('Guard', { faction: 'host' }) },
        unit: {
          'host.squad': record('Squad', { faction: 'host', keywords: [], sizes: [1] }),
          'host.pair': record('Pair', { faction: 'host', keywords: [], sizes: [2] }),
        },
        model: {
          'host.squad.model': record('Squad', { unit: 'host.squad', min: 1, max: 1, wargear: { 'host.squad.weak': 1 } }),
          'host.pair.model': record('Pair', { unit: 'host.pair', min: 2, max: 2, wargear: { 'host.pair.blade': 1 } }),
        },
        'roster-option': {
          'host.squad.weapon': record('Weapon', {
            unit: 'host.squad',
            carrier: 'host.squad.model',
            per: 'carrier',
            choose: { min: 0, max: 1 },
            replaces: { 'host.squad.weak': 1 },
            choices: ['host.squad.strong'],
          }),
          'host.pair.weapon': record('Weapon', {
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
          'host.squad.weak': record('Squad weak', {}),
          'host.squad.strong': record('Squad strong', {}),
          'host.pair.blade': record('Pair blade', {}),
          'host.pair.axe': record('Pair axe', {}),
        },
      },
    },
    { books: { cat: 'host' }, units: { squad: 'host.squad', pair: 'host.pair' } },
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
