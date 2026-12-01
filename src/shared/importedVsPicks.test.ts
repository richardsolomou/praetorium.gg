import { describe, expect, it } from 'vitest'
import { vsDataDefinitions } from '../core/vsDataConstruction'
import { placeModelKinds, vsModels } from './importedVsPicks'

const record = (name: string, data: Record<string, unknown>) => ({ name, data: { formatVersion: 2, ...data } })
const definitions = vsDataDefinitions({
  release: 'test',
  rulesVersion: { edition: '11th', update: 'test' },
  unavailable: [],
  points: [],
  definitions: {
    faction: { host: record('Host', {}) },
    unit: { 'host.squad': record('Squad', { faction: 'host', keywords: [], sizes: [5, 10] }) },
    model: {
      'host.squad.ancient': record('Ancient', { unit: 'host.squad', min: 0, max: 1 }),
      'host.squad.justicar': record('Justicar', { unit: 'host.squad', min: 1, max: 1 }),
      'host.squad.terminator': record('Terminator', {
        unit: 'host.squad',
        min: 3,
        max: 9,
        bySize: [
          { size: 5, min: 3, max: 4 },
          { size: 10, min: 8, max: 9 },
        ],
      }),
    },
  },
})

describe('VS Data model counts from a catalogue squad', () => {
  it('counts a model kind the frozen model map places, though no VS Data model shares its name', () => {
    expect(
      vsModels(
        definitions,
        'host.squad',
        new Map([
          ['terminator', 3],
          ['justicar', 1],
        ]),
        5,
        new Map([['host.squad.ancient', 1]]),
      ),
    ).toEqual({
      'host.squad.ancient': 1,
      'host.squad.justicar': 1,
      'host.squad.terminator': 3,
    })
  })

  it('reads no counts for a model kind the map leaves out whose name matches no model', () => {
    expect(
      vsModels(
        definitions,
        'host.squad',
        new Map([
          ['terminator', 3],
          ['terminatorwithancientsbanner', 1],
          ['justicar', 1],
        ]),
        5,
      ),
    ).toBeNull()
  })

  it('adds the kinds the map places on one model', () => {
    const kinds = new Map([
      ['plain', { name: 'Terminator', count: 2 }],
      ['narthecium', { name: 'Terminator with Narthecium', count: 1 }],
      ['heavy', { name: 'Terminator with Heavy Weapon', count: 1 }],
      ['justicar', { name: 'Justicar', count: 1 }],
    ])
    const { named, placed } = placeModelKinds(kinds, { narthecium: 'host.squad.terminator', heavy: 'host.squad.terminator' })
    expect(vsModels(definitions, 'host.squad', named, 5, placed)).toEqual({
      'host.squad.ancient': 0,
      'host.squad.justicar': 1,
      'host.squad.terminator': 4,
    })
  })
})
