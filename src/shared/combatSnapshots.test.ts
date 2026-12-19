import { describe, expect, it } from 'vitest'
import { datasheetFixture } from '../core/datasheet.fixtures'
import type { CombatantSnapshot } from '../core/combatMatchup'
import { combatantSnapshot, type CombatProjection, unitTotal } from './combatSnapshots'

const mixedUnit = (): CombatantSnapshot => ({
  sheet: datasheetFixture({
    profiles: [
      {
        id: 'light',
        name: 'Light model',
        type: 'Unit',
        values: [
          { name: 'T', value: '4' },
          { name: 'Sv', value: '3+' },
          { name: 'W', value: '1' },
          { name: 'OC', value: '1' },
        ],
      },
      {
        id: 'heavy',
        name: 'Heavy model',
        type: 'Unit',
        values: [
          { name: 'T', value: '4' },
          { name: 'Sv', value: '3+' },
          { name: 'W', value: '3' },
          { name: 'OC', value: '2' },
        ],
      },
    ],
  }),
  models: 8,
  carriers: [
    { name: 'Light model with equipment', modelProfileIds: ['light'], models: 5, weapons: [] },
    { name: 'Heavy model with equipment', modelProfileIds: ['heavy'], models: 3, weapons: [] },
  ],
})

describe('unitTotal', () => {
  it('counts the wounds of each model type in a mixed unit', () => {
    expect(unitTotal(mixedUnit(), 'wounds')).toBe(14)
  })

  it('counts the Wounds a bearer’s wargear adds, as the simulator fields them', () => {
    const unit = mixedUnit()
    unit.carriers = [
      { name: 'Light model', modelProfileIds: ['light'], models: 4, weapons: [] },
      { name: 'Light model with shield', modelProfileIds: ['light'], models: 1, weapons: [], abilities: { shield: 1 } },
      unit.carriers[1]!,
    ]
    unit.rules = [
      { name: 'Shield', heldBy: 'shield', effects: [{ role: 'defender', phases: ['ranged', 'melee'], bearerOnly: true, wounds: 1 }] },
    ]
    expect(unitTotal(unit, 'wounds')).toBe(15)
  })

  it('counts the printed Wounds of a unit the simulator cannot field', () => {
    const unit = mixedUnit()
    unit.sheet.profiles[0]!.values.push({ name: 'InSv', value: '4+*' })
    expect(unitTotal(unit, 'wounds')).toBe(14)
  })

  it('counts the objective control of each model type in a mixed unit', () => {
    expect(unitTotal(mixedUnit(), 'objective-control')).toBe(11)
  })

  it('counts the objective control of every model in a unit of one model type', () => {
    const unit = mixedUnit()
    unit.sheet.profiles.splice(1, 1)
    unit.carriers = [{ name: 'Light model', modelProfileIds: ['light'], models: 8, weapons: [] }]
    expect(unitTotal(unit, 'objective-control')).toBe(8)
  })

  it('leaves an unmatched model type uncalculated', () => {
    const unit = mixedUnit()
    unit.carriers[0]!.modelProfileIds = ['missing']
    expect(unitTotal(unit, 'wounds')).toBeNull()
  })

  it('leaves a mixed unit uncalculated where its loadouts leave some models uncounted', () => {
    const unit = mixedUnit()
    unit.models = 9
    expect(unitTotal(unit, 'objective-control')).toBeNull()
  })

  it('includes attached models with their own characteristics', () => {
    const unit = mixedUnit()
    unit.companions = [{ ...mixedUnit(), models: 1, carriers: [mixedUnit().carriers[1]!] }]
    unit.companions[0]!.carriers[0]!.models = 1
    expect(unitTotal(unit, 'wounds')).toBe(17)
  })
})

describe('combatantSnapshot', () => {
  it('fields the unit and everything attached to it at full strength', () => {
    const { sheet, models, carriers } = mixedUnit()
    const projection = { selected: sheet, models, carriers, rules: [], companions: [{ selected: sheet, models: 1, carriers, rules: [] }] }
    const selection = { active: () => [], choices: {}, appliedDefenceSources: () => [] }
    const snapshot = combatantSnapshot(projection as unknown as CombatProjection, selection as never)
    expect([snapshot.damage, snapshot.startingModels, snapshot.companions?.[0]?.damage]).toEqual([0, 8, 0])
  })
})
