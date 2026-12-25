import { describe, expect, it } from 'vitest'
import { vsDataDefinitions } from '../core/vsDataConstruction'
import { vsModels } from './importedVsPicks'
import { record } from '../core/vsRecord.fixtures'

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

describe('VS Data model counts by name', () => {
  it('reads no counts for a model kind whose name matches no model', () => {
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
})
