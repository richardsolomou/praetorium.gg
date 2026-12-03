import { describe, expect, it } from 'vitest'
import { vsDataDefinitions } from '../../src/core/vsDataConstruction'
import { withSingles } from './vsDataRosters'

const record = (name: string, data: Record<string, unknown>) => ({ name, data: { formatVersion: 2, ...data } })
const definitions = vsDataDefinitions({
  release: 'test',
  rulesVersion: { edition: '11th', update: 'test' },
  unavailable: [],
  points: [],
  definitions: {
    faction: { host: record('Host', {}) },
    unit: { 'host.possessed': record('Possessed', { faction: 'host', keywords: [], sizes: [5] }) },
    model: {
      'host.possessed.possessed': record('Possessed', {
        unit: 'host.possessed',
        min: 4,
        max: 4,
        wargear: { 'host.possessed.mutations': 1 },
      }),
      'host.possessed.champion': record('Possessed Champion', {
        unit: 'host.possessed',
        min: 1,
        max: 1,
        wargear: { 'host.possessed.mutations': 1 },
      }),
    },
    wargear: {
      'host.possessed.mutations': record('Hideous mutations', { unit: 'host.possessed' }),
      'host.possessed.icon': record('Chaos icon', { unit: 'host.possessed' }),
    },
    'roster-option': {
      'host.possessed.champion-wargear': record('Champion wargear', {
        unit: 'host.possessed',
        carrier: 'host.possessed.champion',
        choose: { min: 0, max: 1 },
        per: 'carrier',
        choices: ['host.possessed.icon'],
      }),
    },
  },
})
const counts = { 'host.possessed.possessed': 5, 'host.possessed.champion': 0 }
const surplus = (bag: Record<string, number>) => [{ kind: 'host.possessed.possessed', count: 5, bag: new Map(Object.entries(bag)) }]

describe('taking a model VS Data fixes at one from the surplus of a larger kind', () => {
  it('moves one whose wargear the single kind may be given by its options', () => {
    expect(withSingles(definitions, 'host.possessed', counts, 5, surplus({ 'hideous-mutations': 5, 'chaos-icon': 5 }))?.counts).toEqual({
      'host.possessed.possessed': 4,
      'host.possessed.champion': 1,
    })
  })

  it('moves none whose wargear the single kind neither carries nor may be given', () => {
    expect(withSingles(definitions, 'host.possessed', counts, 5, surplus({ 'hideous-mutations': 5, meltagun: 5 }))).toBeNull()
  })
})
