import { expect, it, vi } from 'vitest'
import { vsRosterData } from '../shared/vsDataLegality'
import { app } from './app'
import { patrolPick } from '../core/combatPatrol'
import type { RosterPick } from '../core/roster'
import { bookOf, onRoster, testVsRoster } from './catalogue.fixtures'
import { rosterSummary } from './rosterTools'
import { record } from '../core/vsRecord.fixtures'
import { vsFirstPickOf } from '../shared/vsDataPicks'
import { gladiusList, intercessorSquad, squadProfileRecords, vsOnlyLoaded, vsOnlyProfiled } from './vsOnly.fixtures'

vi.mock('./app', () => ({ app: vi.fn() }))

// Wraithguard as VS Data fields them: each carries a wraithcannon, which an option swaps for a D-scythe.
const book = {
  ...bookOf({ selectionEntries: [{ id: 'wraithguard', name: 'Wraithguard', type: 'unit' }] }),
  vsRoster: vsRosterData(
    {
      release: 'test',
      rulesVersion: { edition: '11th', update: 'test' },
      unavailable: [],
      points: [],
      definitions: {
        faction: { host: record('Host', {}) },
        unit: { 'host.wraithguard': record('Wraithguard', { faction: 'host', keywords: [], sizes: [5] }) },
        model: {
          'host.wraithguard.model': record('Wraithguard', {
            unit: 'host.wraithguard',
            min: 5,
            max: 5,
            wargear: { 'host.wraithcannon': 1 },
          }),
        },
        'roster-option': {
          'host.wraithguard.weapon': record('Weapon', {
            unit: 'host.wraithguard',
            carrier: 'host.wraithguard.model',
            per: 'carrier',
            choose: { min: 0, max: 1 },
            uniform: true,
            replaces: { 'host.wraithcannon': 1 },
            choices: ['host.d-scythe'],
          }),
        },
        wargear: { 'host.wraithcannon': record('Wraithcannon', {}), 'host.d-scythe': record('D-scythe', {}) },
      },
    },
    { books: { cat: 'host' }, detachments: {}, units: { wraithguard: 'host.wraithguard' }, enhancements: {} },
    null,
    (id) => ({ wraithguard: 'Wraithguard' })[id],
  ),
}

it('reports no free wargear left out where a VS option swaps wargear', async () => {
  vi.mocked(app).mockReturnValue({ catalogueFor: async () => book, rulesFor: async () => null } as never)
  const roster = {
    name: 'Army',
    catalogueId: 'cat',
    detachmentIds: [],
    disposition: null,
    limit: 2000,
    picks: [{ entryId: 'wraithguard', vs: { models: {}, options: {} } }],
  }
  expect((await rosterSummary(roster))?.freeWargearLeftOut).toEqual([])
})

// Legionaries as VS Data fields them: the champion and the legionaries each have an option offering only a Chaos Icon,
// and the unit takes one icon across both.
const legionaries = {
  ...bookOf({ selectionEntries: [{ id: 'legionaries', name: 'Legionaries', type: 'unit' }] }),
  vsRoster: vsRosterData(
    {
      release: 'test',
      rulesVersion: { edition: '11th', update: 'test' },
      unavailable: [],
      points: [],
      definitions: {
        faction: { host: record('Host', {}) },
        unit: {
          'host.legionaries': record('Legionaries', {
            faction: 'host',
            keywords: [],
            sizes: [5, 10],
            optionGroups: [
              {
                max: 1,
                options: [
                  { option: 'host.legionaries.legionary-wargear', choices: ['host.icon'] },
                  { option: 'host.legionaries.champion-wargear', choices: ['host.icon'] },
                ],
              },
            ],
          }),
        },
        model: {
          'host.legionaries.champion': record('Aspiring Champion', { unit: 'host.legionaries', min: 1, max: 1, wargear: {} }),
          'host.legionaries.legionary': record('Legionary', { unit: 'host.legionaries', min: 4, max: 9, wargear: {} }),
        },
        'roster-option': {
          'host.legionaries.legionary-wargear': record('Legionary wargear', {
            unit: 'host.legionaries',
            carrier: 'host.legionaries.legionary',
            per: 'carrier',
            choose: { min: 0, max: 1 },
            choices: ['host.icon'],
          }),
          'host.legionaries.champion-wargear': record('Aspiring Champion wargear', {
            unit: 'host.legionaries',
            carrier: 'host.legionaries.champion',
            per: 'carrier',
            choose: { min: 0, max: 1 },
            choices: ['host.icon'],
          }),
        },
        wargear: { 'host.icon': record('Chaos Icon', {}) },
      },
    },
    { books: { cat: 'host' }, detachments: {}, units: { legionaries: 'host.legionaries' }, enhancements: {} },
    null,
    (id) => ({ legionaries: 'Legionaries' })[id],
  ),
}
const legionariesWith = (options: Record<string, Record<string, number>>) => ({
  name: 'Army',
  catalogueId: 'cat',
  detachmentIds: [],
  disposition: null,
  limit: 2000,
  picks: [{ entryId: 'legionaries', vs: { models: { 'host.legionaries.champion': 1, 'host.legionaries.legionary': 9 }, options } }],
})

it('names a free item two options share a limit on once', async () => {
  vi.mocked(app).mockReturnValue({ catalogueFor: async () => legionaries, rulesFor: async () => null } as never)
  const leftOut = (await rosterSummary(legionariesWith({})))?.freeWargearLeftOut
  expect(leftOut?.map((item) => item.wargear)).toEqual(['Chaos Icon'])
})

it('names no free item whose shared limit the unit has reached', async () => {
  vi.mocked(app).mockReturnValue({ catalogueFor: async () => legionaries, rulesFor: async () => null } as never)
  const roster = legionariesWith({ 'host.legionaries.champion-wargear': { 'host.icon': 1 } })
  expect((await rosterSummary(roster))?.freeWargearLeftOut).toEqual([])
})

it('measures the free wargear a unit leaves out the same wherever it is planned to start', async () => {
  const loaded = vsOnlyProfiled(vsOnlyLoaded(squadProfileRecords))
  vi.mocked(app).mockReturnValue({ catalogueFor: async () => loaded, rulesFor: async () => null } as never)
  const squad = { entryId: intercessorSquad.entryId, vs: vsFirstPickOf(loaded, gladiusList, intercessorSquad.entryId)! }
  const wargear = async (start: Pick<RosterPick, 'embarkedIn' | 'startsIn'>) => {
    const picks = [{ ...squad, ...start }, squad]
    const list = { ...gladiusList, detachmentIds: [...gladiusList.detachmentIds] }
    const summary = await rosterSummary({ name: 'Army', disposition: null, ...list, picks })
    return [summary?.freeWargearLeftOut, summary?.wargearTradeOffs]
  }
  // Each is fielded alone to measure it, where the place its plan names isn't.
  const unplanned = await wargear({})
  expect(unplanned[0]).toEqual([1, 2].map((entry) => ({ unit: 'Intercessor Squad', entry, wargear: 'Grenade Launcher' })))
  expect(await wargear({ embarkedIn: 1 })).toEqual(unplanned)
  expect(await wargear({ startsIn: 'strategic-reserves' })).toEqual(unplanned)
})

/** A book with one Combat Patrol, whose one unit has `datasheet` where the release records one. */
const patrolBook = (datasheet: { profile?: object; unit?: object }) =>
  onRoster(
    bookOf({ selectionEntries: [{ id: 'captain', name: 'Captain', type: 'unit' }] }),
    testVsRoster(
      {
        definitions: {
          faction: { host: record('Host', {}) },
          detachment: { 'host.strike': record('Strike', { faction: 'host' }) },
          'combat-patrol': {
            'host.strike': record('Strike', {
              units: [
                {
                  id: 'walker',
                  name: 'Strike Walker',
                  warlord: true,
                  models: [{ name: 'Walker', count: 1, wargear: [{ name: 'Fist', count: 1 }], ...datasheet.profile }],
                  ...datasheet.unit,
                },
              ],
              enhancements: [{ id: 'host.strike.relic', name: 'Relic' }],
              stratagems: [],
            }),
          },
        },
      },
      { books: { cat: 'host' } },
    ),
  )

// No other tool answers a patrol unit's stats, as it is no datasheet of its book.
it('gives a Combat Patrol unit the stats its release records, and none from a release without them', async () => {
  const patrol = 'combat-patrol:host.strike'
  const unitOf = async (loaded: object) => {
    vi.mocked(app).mockReturnValue({ catalogueFor: async () => loaded, rulesFor: async () => null } as never)
    const list = { name: '', catalogueId: 'cat', detachmentIds: [patrol], disposition: null, limit: 0, picks: [patrolPick(patrol)] }
    return (await rosterSummary(list))!.units[0]!
  }
  const recorded = {
    profile: { profile: { movement: 8, toughness: 8, save: 2, wounds: 8, leadership: 6, objectiveControl: 3 } },
    unit: {
      keywords: ['VEHICLE'],
      coreAbilities: [{ ability: 'deep-strike' }, { ability: 'damaged', wounds: 4 }],
      weapons: [
        {
          name: 'Fist',
          profiles: [{ range: 'melee', attacks: 5, skill: 3, strength: 12, armourPenetration: -2, damage: 3, keywords: [] }],
        },
      ],
    },
  }
  expect(await unitOf(patrolBook(recorded))).toMatchObject({
    name: 'Strike Walker',
    profiles: [
      { name: 'Walker', type: 'Unit' },
      { name: 'Fist', type: 'Melee Weapons', count: 1 },
    ],
    keywords: ['VEHICLE'],
    abilities: ['Deep Strike', 'Damaged: 1-4 Wounds Remaining'],
  })
  expect(await unitOf(patrolBook({}))).toEqual({
    name: 'Strike Walker',
    models: 1,
    warlord: true,
    wargear: [{ name: 'Fist', count: 1 }],
  })
})
