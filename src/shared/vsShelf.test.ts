import { describe, expect, it } from 'vitest'
import { vsDataDefinitions } from '../core/vsDataConstruction'
import { vsShelfOf } from './cataloguePicker'

const record = (name: string, data: Record<string, unknown> = {}) => ({ name, data: { formatVersion: 2, ...data } })
const unit = (keywords: string[]) => record('Unit', { faction: 'test', keywords, sizes: [2] })
const model = (unitId: string, keywords: string[] = []) => record('Model', { unit: unitId, min: 1, max: 1, wargear: {}, keywords })

/**
 * A guard led by one Epic Hero and a squad led by one Character, each the later of their models by ID, as `modelsOf` lists
 * them, so neither is the first model; and a pack of beasts whose first model is a wolf.
 */
const definitions = vsDataDefinitions({
  release: 'test',
  rulesVersion: { edition: '11th', update: 'test' },
  unavailable: [],
  points: [],
  definitions: {
    faction: { test: record('Test') },
    unit: {
      guard: unit(['INFANTRY', 'BATTLELINE']),
      squad: unit(['INFANTRY', 'BATTLELINE']),
      pack: unit(['IMPERIUM']),
    },
    model: {
      'guard.trooper': model('guard'),
      'guard.warden': model('guard', ['CHARACTER', 'EPIC HERO']),
      'squad.trooper': model('squad'),
      'squad.veteran': model('squad', ['CHARACTER']),
      'pack.wolf': model('pack', ['BEASTS']),
      'pack.wolf-handler': model('pack', ['INFANTRY']),
    },
  },
})

describe('a VS Data unit with no catalogue entry is shelved', () => {
  it('an Epic Hero’s where any model is one, ahead of its own Battleline', () => {
    expect(vsShelfOf(definitions, 'guard', ['INFANTRY', 'BATTLELINE'])).toBe('epic-hero')
  })

  it('a Character’s where any model is one, ahead of its own Battleline', () => {
    expect(vsShelfOf(definitions, 'squad', ['INFANTRY', 'BATTLELINE'])).toBe('character')
  })

  it('by its first model’s keywords otherwise, reading BEASTS as Beasts', () => {
    expect(vsShelfOf(definitions, 'pack', ['IMPERIUM'])).toBe('beast')
  })
})
