import { describe, expect, it } from 'vitest'
import type { ComparedUnit } from '../../../core/variantComparison'
import { type Comparison, distinctLabels, groupLabels, type Member, rosterMarks, summaryOf } from './variantCompare'

const unit = (position: number, models: number): ComparedUnit => ({
  models,
  points: models * 10,
  wargear: [],
  warlord: false,
  enhancement: null,
  upgrades: [],
  joins: null,
  rides: null,
  position,
})
const datasheets = [{ datasheet: ':warriors', name: 'Necron Warriors', group: 'battleline' as const }]

describe('marking the open list against another', () => {
  it("puts each mark on the editor's key for the unit, not on its position", () => {
    const { byKey } = rosterMarks(datasheets, { ':warriors': [unit(0, 10), unit(1, 20)] }, { ':warriors': [unit(0, 10)] }, [7, 3])
    expect([...byKey]).toEqual([[3, { mark: 'added' }]])
  })
})

describe('what the panel says a list changes from the base', () => {
  it('names a detachment taken and a borrowed one dropped', () => {
    const member = (id: string, detachments: string[], setup: Member['setup']): Member => ({
      id,
      points: 2000,
      budget: 2000,
      detachments,
      setup,
      units: {},
    })
    const base = member('base', ['Awakened Dynasty', 'Hypercrypt Legion (borrowed)'], [])
    const variant = member('variant', ['Awakened Dynasty', 'Annihilation Legion'], ['detachment'])
    const comparison: Comparison = { total: 2, datasheets: [], members: [base, variant] }
    expect(summaryOf(comparison, variant, base)).toEqual([
      { tone: 'changed', text: 'Detachment: + Annihilation Legion, − Hypercrypt Legion (borrowed)' },
    ])
  })

  it("names a datasheet's changed squads as one part, saying each change", () => {
    const member = (id: string, models: number): Member => ({
      id,
      points: 2000,
      budget: 2000,
      detachments: [],
      setup: [],
      units: { ':warriors': [unit(0, models), unit(1, models)] },
    })
    const base = member('base', 10)
    const variant = member('variant', 20)
    const comparison: Comparison = { total: 2, datasheets, members: [base, variant] }
    expect(summaryOf(comparison, variant, base)).toEqual([
      {
        tone: 'changed',
        text: 'Necron Warriors ×2',
        said: 'Necron Warriors 10 → 20 models, Necron Warriors 10 → 20 models',
        detail: 'Necron Warriors 10 → 20 models, Necron Warriors 10 → 20 models',
        units: 2,
        datasheet: 'Necron Warriors',
      },
    ])
  })
})

describe('what the editor calls each list of a group', () => {
  it('tells apart lists whose names read alike, even one named like another with its place', () => {
    expect(distinctLabels(['Base', 'Raid', 'Raid', 'Raid (Variant 2)'])).toEqual([
      'Base',
      'Raid (Variant 2) (Variant 2)',
      'Raid (Variant 3)',
      'Raid (Variant 2) (Variant 4)',
    ])
  })
})

describe('what a group calls its lists', () => {
  const called = (...names: string[]) =>
    groupLabels(
      names.map((name) => ({ name })),
      ({ name }) => name,
    )

  it('leaves the base name out of each variant', () => {
    expect(called('Gladius', 'Gladius · 2', 'Gladius · Raid', 'Patrol')).toEqual(['Base', 'Variant 2', 'Raid', 'Patrol'])
  })

  it('tells apart two variants that read alike once shortened', () => {
    expect(called('Gladius', 'Gladius · Raid', 'Raid')).toEqual(['Base', 'Raid (Variant 2)', 'Raid (Variant 3)'])
  })
})
