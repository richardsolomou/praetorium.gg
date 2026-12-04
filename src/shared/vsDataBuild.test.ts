import { describe, expect, it } from 'vitest'
import { buildIndex } from '../core/catalogue'
import type { LoadedCatalogue } from './catalogueIndex'
import type { RosterPick } from '../core/roster'
import { buildPick, vsOwnSelections, vsPickKeywords, vsPickModelKeywords } from './vsDataBuild'
import { rosterDatasheetSelections } from './rosterDatasheetContext'
import { textFactsOfVsData } from './vsDataEffects'
import { vsRosterData } from './vsDataLegality'

const bounded = (min: number, max: number) => [
  { id: 'min', type: 'min' as const, value: min, field: 'selections', scope: 'parent' },
  { id: 'max', type: 'max' as const, value: max, field: 'selections', scope: 'parent' },
]
const index = buildIndex(
  [
    { gameSystem: { id: 'gs', name: 'Test', costTypes: [{ id: 'pts', name: 'pts' }] } },
    {
      catalogue: {
        id: 'bs-host',
        name: 'Host',
        sharedSelectionEntries: [
          {
            id: 'bs-mob',
            name: 'Mob',
            type: 'unit',
            selectionEntries: [{ id: 'grunt', name: 'Grunt', type: 'model', constraints: bounded(1, 20) }],
            selectionEntryGroups: [
              { id: 'special', name: 'Special weapon', selectionEntries: [{ id: 'melta-entry', name: 'Melta', type: 'upgrade' }] },
            ],
          },
        ],
      },
    },
  ],
  'test-revision',
)
const record = (name: string, data: Record<string, unknown>) => ({ name, data: { formatVersion: 2, ...data } })
const vsRoster = vsRosterData(
  {
    release: 'test',
    rulesVersion: { edition: '11th', update: 'test' },
    unavailable: [],
    points: [],
    definitions: {
      faction: { host: record('Host', {}) },
      unit: { 'host.mob': record('Mob', { faction: 'host', keywords: ['INFANTRY'], sizes: [10, 20] }) },
      model: {
        'host.mob.grunt': record('Grunt', { unit: 'host.mob', min: 10, max: 20, wargear: {} }),
        'host.mob.boss': record('Boss', { unit: 'host.mob', min: 0, max: 1, wargear: {}, keywords: ['CHARACTER'] }),
      },
      'roster-option': {
        'host.mob.special': record('Special weapon', {
          unit: 'host.mob',
          carrier: 'host.mob.grunt',
          choose: { min: 0, max: 1 },
          choices: ['host.mob.melta'],
        }),
      },
      wargear: { 'host.mob.melta': record('Melta', {}) },
    },
  },
  { books: { 'bs-host': 'host' }, detachments: {}, units: { 'bs-mob': 'host.mob' }, enhancements: {} },
  null,
  () => 'Mob',
)
const built = (models?: number, vs?: RosterPick['vs']) =>
  buildPick(
    { index, vsRoster } as LoadedCatalogue,
    { entryId: 'bs-mob', models, ...(vs ? { vs } : {}) },
    { catalogueId: 'bs-host', detachmentIds: [] },
    {},
    'priced',
  )

describe('a catalogue pick of a datasheet VS Data sizes', () => {
  it('steps between the sizes VS Data fields', () => expect(built(10)!.size.options).toEqual([10, 20]))

  it('fields the nearest of them for a size between', () => expect(built(14)!.size.models).toBe(10))

  it('starts at the smallest of them', () => expect(built()!.size.models).toBe(10))
})

describe('a VS pick moved into this rules version', () => {
  it('builds by VS Data where the version holds its models', () =>
    expect(built(undefined, { models: { 'host.mob.grunt': 10 }, options: {} })!.vs).toBeDefined())

  it('builds by its catalogue choices where the version no longer holds them', () =>
    expect(built(undefined, { models: { 'host.mob.ghost': 10 }, options: {} })!.vs).toBeUndefined())
})

describe('a VS pick’s catalogue tree', () => {
  const taking = (count: number) =>
    built(undefined, { models: { 'host.mob.grunt': 10 }, options: { 'host.mob.special': { 'host.mob.melta': count } } })

  it('does not hold a choice the options map files under no catalogue option', () => expect(taking(1)!.vs?.offTree).toBe(true))

  it('holds a pick that takes no choice', () => expect(taking(0)!.vs?.offTree).toBeUndefined())

  it('holds a choice the options map files under a catalogue option', () => {
    const shell = { 'bs-mob': { 'host.mob.special': { 'host.mob.melta': [['special', 'melta-entry'] as [string, string]] } } }
    const filed = buildPick(
      { index, vsRoster: { ...vsRoster, shell } } as LoadedCatalogue,
      { entryId: 'bs-mob', vs: { models: { 'host.mob.grunt': 10 }, options: { 'host.mob.special': { 'host.mob.melta': 1 } } } },
      { catalogueId: 'bs-host', detachmentIds: [] },
      {},
      'loadout',
    )
    expect(filed!.vs?.offTree).toBeUndefined()
  })
})

describe('a VS pick’s keywords', () => {
  const keywordsOf = (models: Record<string, number>) =>
    vsPickKeywords(
      { index, vsRoster } as LoadedCatalogue,
      { catalogueId: 'bs-host', detachmentIds: [], limit: 2000 },
      [{ entryId: 'bs-mob', vs: built(undefined, { models, options: {} })!.vs }],
      0,
    )

  it('take a fielded model’s own', () => expect(keywordsOf({ 'host.mob.grunt': 9, 'host.mob.boss': 1 })).toContain('Character'))

  it('leave out those of a model it does not field', () => expect(keywordsOf({ 'host.mob.grunt': 10 })).not.toContain('Character'))

  it('hold a keyword only some models have on those models', () =>
    expect(
      vsPickModelKeywords(
        { index, vsRoster } as LoadedCatalogue,
        built(undefined, { models: { 'host.mob.grunt': 9, 'host.mob.boss': 1 }, options: {} })!.vs!,
      ),
    ).toEqual([{ models: ['Boss'], keywords: ['Character'] }]))
})

describe('a VS pick holding an upgrade that removes a keyword', () => {
  const mounted = {
    ...vsRosterData(
      {
        release: 'test',
        rulesVersion: { edition: '11th', update: 'test' },
        unavailable: [],
        points: [],
        definitions: {
          faction: { host: record('Host', {}) },
          unit: {
            'host.mob': record('Mob', { faction: 'host', keywords: ['INFANTRY'], sizes: [10, 20], wargear: { 'host.mob.steed': 1 } }),
          },
          model: { 'host.mob.grunt': record('Grunt', { unit: 'host.mob', min: 10, max: 20, wargear: {}, keywords: ['INFANTRY'] }) },
          wargear: { 'host.mob.steed': record('Steed', { rules: ['host.mob.ride'] }) },
        },
      },
      { books: { 'bs-host': 'host' }, detachments: {}, units: { 'bs-mob': 'host.mob' }, enhancements: {} },
      null,
      () => 'Mob',
    ),
    facts: {
      'ability:host.mob.ride': textFactsOfVsData({
        removes: { keywords: [{ keyword: 'INFANTRY', to: 'unit' }] },
        grants: { keywords: [{ keyword: 'MOUNTED', to: 'unit' }] },
      }),
    },
  }
  const loaded = { index, vsRoster: mounted } as unknown as LoadedCatalogue
  const vs = buildPick(
    loaded,
    { entryId: 'bs-mob', vs: { models: { 'host.mob.grunt': 10 }, options: {} } },
    { catalogueId: 'bs-host', detachmentIds: [] },
    {},
    'priced',
  )!.vs

  it('loses it on its models too', () => expect(vsPickModelKeywords(loaded, vs!)).toEqual([]))

  it('loses the keyword', () =>
    expect(
      vsPickKeywords(loaded, { catalogueId: 'bs-host', detachmentIds: [], limit: 2000 }, [{ entryId: 'bs-mob', vs }], 0),
    ).not.toContain('Infantry'))
})

describe('a VS pick holding a rule that lets it join units', () => {
  // The Mob's Steed gives the rule; a release's facts name the units it joins and, as Murdermind does, the role.
  const holding = (attachment: Record<string, unknown>) => {
    const loaded = {
      index,
      vsRoster: {
        ...vsRosterData(
          {
            release: 'test',
            rulesVersion: { edition: '11th', update: 'test' },
            unavailable: [],
            points: [],
            definitions: {
              faction: { host: record('Host', {}) },
              unit: {
                'host.mob': record('Mob', { faction: 'host', keywords: ['INFANTRY'], sizes: [10, 20], wargear: { 'host.mob.steed': 1 } }),
              },
              model: { 'host.mob.grunt': record('Grunt', { unit: 'host.mob', min: 10, max: 20, wargear: {}, keywords: ['INFANTRY'] }) },
              wargear: { 'host.mob.steed': record('Steed', { rules: ['host.mob.ride'] }) },
            },
          },
          { books: { 'bs-host': 'host' }, detachments: {}, units: { 'bs-mob': 'host.mob' }, enhancements: {} },
          null,
          () => 'Mob',
        ),
        facts: { 'ability:host.mob.ride': textFactsOfVsData({ attachment }) },
      },
    } as unknown as LoadedCatalogue
    const vs = buildPick(
      loaded,
      { entryId: 'bs-mob', vs: { models: { 'host.mob.grunt': 10 }, options: {} } },
      { catalogueId: 'bs-host', detachmentIds: [] },
      {},
      'priced',
    )!.vs!
    return vsOwnSelections(loaded, 'bs-mob', vs)?.claims?.()
  }

  it('claims the units a supports rule names in the support role', () =>
    expect(holding({ units: ['Ember Drones'], role: 'supports' })).toEqual([
      { kind: 'support', claim: { names: ['Ember Drones'], kind: 'support' } },
    ]))

  it('claims the units a leads rule names as their Leader', () =>
    expect(holding({ units: ['Ember Drones'], role: 'leads' })).toEqual([
      { kind: 'leader', claim: { names: ['Ember Drones'], kind: 'leader' } },
    ]))
})

describe('a roster unit asked for a size', () => {
  const fielded = (pick: RosterPick) =>
    rosterDatasheetSelections({ index, vsRoster, detachments: new Map() } as unknown as LoadedCatalogue, {
      catalogueId: 'bs-host',
      detachmentIds: [],
      picks: [pick],
    }).unitSelections[0]

  it('does not refuse a VS pick its saved catalogue size disagrees with', () =>
    expect(
      fielded({ entryId: 'bs-mob', models: 10, vs: { models: { 'host.mob.grunt': 20 }, options: {} } })?.refusedModels,
    ).toBeUndefined())

  it('refuses a size its catalogue build does not field', () =>
    expect(fielded({ entryId: 'bs-mob', models: 15, vs: { models: { 'host.mob.ghost': 15 }, options: {} } })?.refusedModels).toBe(15))
})

describe('a roster unit only VS Data defines', () => {
  const beasts = vsRosterData(
    {
      release: 'test',
      rulesVersion: { edition: '11th', update: 'test' },
      unavailable: [],
      points: [],
      definitions: {
        faction: { host: record('Host', {}) },
        unit: { 'host.beast': record('Beast', { faction: 'host', keywords: ['MONSTER'], sizes: [1] }) },
        model: { 'host.beast.beast': record('Beast', { unit: 'host.beast', min: 1, max: 1, wargear: {} }) },
      },
    },
    { books: { 'bs-host': 'host' }, detachments: {}, units: {}, enhancements: {} },
    null,
    () => 'Beast',
  )
  const fielded = rosterDatasheetSelections({ index, vsRoster: beasts, detachments: new Map() } as unknown as LoadedCatalogue, {
    catalogueId: 'bs-host',
    detachmentIds: [],
    picks: [{ entryId: 'vs:host.beast', vs: { models: { 'host.beast.beast': 1 }, options: {} } }],
  })

  it('keeps its place in the list with no catalogue tree', () =>
    expect(fielded.unitSelections.map((unit) => [unit.pickIndex, unit.selectionIndex])).toEqual([[0, undefined]]))
})
