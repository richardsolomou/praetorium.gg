import { describe, expect, it } from 'vitest'
import { attachmentOf } from '../core/attach'
import { buildIndex } from '../core/catalogue'
import type { LoadedCatalogue } from './catalogueIndex'
import type { RosterPick } from '../core/roster'
import type { VsBuiltUnit } from '../core/vsDataBuild'
import { buildPick, vsOwnSelections, vsPickKeywords, vsPickModelKeywords } from './vsDataBuild'
import { rosterDatasheetSelections } from './rosterDatasheetContext'
import { textFactsOfVsData } from './vsDataEffects'
import { vsRosterData } from './vsDataLegality'
import { onRoster } from '../server/catalogue.fixtures'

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
    },
  },
  { books: { 'bs-host': 'host' }, detachments: {}, units: { 'bs-mob': 'host.mob' }, enhancements: {} },
  null,
  () => 'Mob',
)
const built = (models?: number, vs?: RosterPick['vs']) =>
  buildPick(
    onRoster({ index, detachments: new Map() }, vsRoster) as unknown as LoadedCatalogue,
    { entryId: 'bs-mob', models, ...(vs ? { vs } : {}) },
    { catalogueId: 'bs-host', detachmentIds: [] },
    {},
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

describe('a VS pick’s keywords', () => {
  const keywordsOf = (models: Record<string, number>) =>
    vsPickKeywords(
      onRoster({ index, detachments: new Map() }, vsRoster) as unknown as LoadedCatalogue,
      { catalogueId: 'bs-host', detachmentIds: [], limit: 2000 },
      [{ entryId: 'bs-mob', vs: built(undefined, { models, options: {} })!.vs }],
      0,
    )

  it('take a fielded model’s own', () => expect(keywordsOf({ 'host.mob.grunt': 9, 'host.mob.boss': 1 })).toContain('Character'))

  it('leave out those of a model it does not field', () => expect(keywordsOf({ 'host.mob.grunt': 10 })).not.toContain('Character'))

  it('hold a keyword only some models have on those models', () =>
    expect(
      vsPickModelKeywords(
        onRoster({ index, detachments: new Map() }, vsRoster) as unknown as LoadedCatalogue,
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
  const loaded = onRoster({ index, detachments: new Map() }, mounted) as unknown as LoadedCatalogue
  const vs = buildPick(
    loaded,
    { entryId: 'bs-mob', vs: { models: { 'host.mob.grunt': 10 }, options: {} } },
    { catalogueId: 'bs-host', detachmentIds: [] },
    {},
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
    const loaded = onRoster(
      { index, detachments: new Map() },
      {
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
    ) as unknown as LoadedCatalogue
    const vs = buildPick(
      loaded,
      { entryId: 'bs-mob', vs: { models: { 'host.mob.grunt': 10 }, options: {} } },
      { catalogueId: 'bs-host', detachmentIds: [] },
      {},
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

describe('a VS pick holding an Enhancement a catalogue association asks about', () => {
  // A Chronomancer the catalogue lets support Necron Warriors, and Lokhust Heavy Destroyers while its tree holds Murdermind.
  const cryptek = buildIndex(
    [
      { gameSystem: { id: 'gs', name: 'Test', costTypes: [{ id: 'pts', name: 'pts' }] } },
      {
        catalogue: {
          id: 'bs-host',
          name: 'Host',
          sharedSelectionEntries: [
            {
              id: 'chronomancer',
              name: 'Chronomancer',
              type: 'model',
              profiles: [
                {
                  id: 'support',
                  name: 'Support',
                  characteristics: [{ name: 'Description', $text: 'This model can be attached to the following units:\n■ IMMORTALS' }],
                },
              ],
              selectionEntries: [{ id: 'murdermind', name: 'Murdermind', type: 'upgrade' }],
              associations: [
                {
                  name: 'Supporting',
                  childId: 'unit',
                  action: 'group',
                  conditions: [
                    {
                      type: 'atLeast',
                      value: 1,
                      field: 'selections',
                      scope: 'self',
                      childId: 'murdermind',
                      includeChildSelections: true,
                      queryFromSelf: true,
                    },
                    { type: 'instanceOf', value: 1, field: 'selections', scope: 'self', childId: 'heavy-destroyers' },
                  ],
                },
                {
                  name: 'Supporting',
                  childId: 'unit',
                  action: 'group',
                  conditions: [{ type: 'instanceOf', value: 1, field: 'selections', scope: 'self', childId: 'warriors' }],
                },
              ],
            },
            { id: 'immortals', name: 'Immortals', type: 'unit' },
            { id: 'heavy-destroyers', name: 'Lokhust Heavy Destroyers', type: 'unit' },
            { id: 'warriors', name: 'Necron Warriors', type: 'unit' },
          ],
          // The book's datasheets, the units an association can name as hosts.
          entryLinks: [
            { id: 'immortals-link', name: 'Immortals', type: 'selectionEntry', targetId: 'immortals' },
            { id: 'heavy-link', name: 'Lokhust Heavy Destroyers', type: 'selectionEntry', targetId: 'heavy-destroyers' },
            { id: 'warriors-link', name: 'Necron Warriors', type: 'selectionEntry', targetId: 'warriors' },
          ],
        },
      },
    ],
    'test-revision',
  )
  const loaded = {
    index: cryptek,
    vsRoster: vsRosterData(
      {
        release: 'test',
        rulesVersion: { edition: '11th', update: 'test' },
        unavailable: [],
        points: [],
        definitions: {
          faction: { host: record('Host', {}) },
          unit: { 'host.chronomancer': record('Chronomancer', { faction: 'host', keywords: ['CHARACTER'], sizes: [1] }) },
          model: { 'host.chronomancer.model': record('Chronomancer', { unit: 'host.chronomancer', min: 1, max: 1, wargear: {} }) },
          enhancement: {
            'host.murdermind': record('Murdermind', { detachment: 'host.legion', type: 'upgrade', eligibility: { anyOf: [] } }),
          },
        },
      },
      { books: { 'bs-host': 'host' }, detachments: {}, units: { chronomancer: 'host.chronomancer' }, enhancements: {} },
      null,
      () => 'Chronomancer',
    ),
  } as unknown as LoadedCatalogue

  it('keeps the hosts its datasheet gives and gains none from an association asking about its Enhancement', () => {
    const vs = { unit: { unit: 'host.chronomancer', enhancement: 'host.murdermind' }, size: { models: 1 } } as VsBuiltUnit
    const own = vsOwnSelections(loaded, 'chronomancer', vs)
    expect(attachmentOf(cryptek.definitions.get('chronomancer')!, cryptek, own)?.targets).toEqual(['IMMORTALS', 'Necron Warriors'])
  })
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

  // It has no catalogue tree, so it stands in the roster by its own ID, which the simulator fields it from (`vsOnlySheet`).
  it('keeps its place in the list, standing by its own ID', () =>
    expect([fielded.unitSelections.map((unit) => [unit.pickIndex, unit.selectionIndex]), fielded.selections]).toEqual([
      [[0, 0]],
      [{ id: 'vs:host.beast' }],
    ]))
})
