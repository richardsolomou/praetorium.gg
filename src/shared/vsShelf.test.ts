import { describe, expect, it } from 'vitest'
import { vsDataDefinitions } from '../core/vsDataConstruction'
import { vsShelfOf } from './cataloguePicker'

const record = (name: string, data: Record<string, unknown> = {}) => ({ name, data: { formatVersion: 2, ...data } })
const unit = (keywords: string[]) => record('Unit', { faction: 'test', keywords, sizes: [2] })
const model = (unitId: string, keywords: string[] = []) => record('Model', { unit: unitId, min: 1, max: 1, wargear: {}, keywords })

/** A guard led by one Epic Hero, a squad led by one Character, and a pack of beasts with a handler, its models listed by ID. */
const definitions = vsDataDefinitions({
  release: 'test',
  rulesVersion: { edition: '11th', update: 'test' },
  unavailable: [],
  points: [],
  definitions: {
    faction: { test: record('Test') },
    unit: {
      guard: unit(['INFANTRY', 'BATTLELINE']),
      squad: unit(['INFANTRY']),
      pack: unit(['IMPERIUM']),
    },
    model: {
      'guard.trooper': model('guard'),
      'guard.hero': model('guard', ['CHARACTER', 'EPIC HERO']),
      'squad.trooper': model('squad'),
      'squad.officer': model('squad', ['CHARACTER']),
      'pack.wolf': model('pack', ['BEASTS']),
      'pack.wolf-handler': model('pack', ['INFANTRY']),
    },
  },
})

describe('a VS Data unit with no catalogue entry is shelved', () => {
  it('an Epic Hero’s where any model is one, ahead of its own Battleline', () => {
    expect(vsShelfOf(definitions, 'guard', ['INFANTRY', 'BATTLELINE'])).toBe('epic-hero')
  })

  it('a Character’s where any model is one', () => {
    expect(vsShelfOf(definitions, 'squad', ['INFANTRY'])).toBe('character')
  })

  it('by its first model’s keywords otherwise, reading BEASTS as Beasts', () => {
    expect(vsShelfOf(definitions, 'pack', ['IMPERIUM'])).toBe('beast')
  })
})
