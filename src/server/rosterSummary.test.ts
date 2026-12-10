import { expect, it, vi } from 'vitest'
import { vsRosterData } from '../shared/vsDataLegality'
import { app } from './app'
import { bookOf, categories, points } from './catalogue.fixtures'
import { rosterSummary } from './rosterTools'

vi.mock('./app', () => ({ app: vi.fn() }))

const record = (name: string, data: Record<string, unknown>) => ({ name, data: { formatVersion: 2, ...data } })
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

it('names each unit by the section a readable list writes it under', async () => {
  const heroes = bookOf({
    selectionEntries: [
      { id: 'hero', name: 'Hero', type: 'unit', costs: points(100), categoryLinks: categories('Epic Hero', 'Character') },
      { id: 'tank', name: 'Tank', type: 'unit', costs: points(150), categoryLinks: categories('Vehicle') },
    ],
  })
  vi.mocked(app).mockReturnValue({ catalogueFor: async () => heroes, rulesFor: async () => null } as never)
  const summary = await rosterSummary({
    name: 'Army',
    catalogueId: 'cat',
    detachmentIds: [],
    disposition: null,
    limit: 2000,
    picks: [{ entryId: 'hero' }, { entryId: 'tank' }],
  })
  expect(summary?.units.map((unit) => [unit.name, unit.group])).toEqual([
    ['Hero', 'character'],
    ['Tank', 'other'],
  ])
})
