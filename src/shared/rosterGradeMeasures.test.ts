import { describe, expect, it } from 'vitest'
import { datasheetFixture } from '../core/datasheet.fixtures'
import type { CombatantSnapshot } from '../core/combatMatchup'
import type { UnitGeneration } from '../core/rosterGrades'
import { factsKey, type TextFactsByKey } from '../core/textFacts'
import { ADVANCE_AND_CHARGE } from '../core/unitReach'
import { bookWithFacts, categories, fixtureToken } from '../server/catalogue.fixtures'
import type { LoadedCatalogue } from './catalogueIndex'
import { measureRosterUnits, unitTotal } from './rosterGradeMeasures'
import { vsRosterData } from './vsDataLegality'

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

  it('leaves an unmatched model type uncalculated', () => {
    const unit = mixedUnit()
    unit.carriers[0]!.modelProfileIds = ['missing']
    expect(unitTotal(unit, 'wounds')).toBeNull()
  })

  it('includes attached models with their own characteristics', () => {
    const unit = mixedUnit()
    unit.companions = [{ ...mixedUnit(), models: 1, carriers: [mixedUnit().carriers[1]!] }]
    unit.companions[0]!.carriers[0]!.models = 1
    expect(unitTotal(unit, 'wounds')).toBe(17)
  })
})

describe("a unit's movement by its abilities' VS Data records", () => {
  const swift = 'Each time this unit Advances, it surges. Each time it Advances, add 6" to its Move.'
  const worded = bookWithFacts(
    {
      selectionEntries: [
        {
          id: 'runner',
          name: 'Runner',
          type: 'model',
          categoryLinks: categories('Faction: Host', 'Infantry'),
          profiles: [
            {
              id: 'runner-stats',
              name: 'Runner',
              typeName: 'Unit',
              characteristics: Object.entries({ M: '6"', T: '4', Sv: '3+', W: '2' }).map(([name, $text]) => ({ name, $text })),
            },
            { id: 'swift', name: 'Swift', typeName: 'Abilities', characteristics: [{ name: 'Description', $text: swift }] },
          ],
        },
      ],
    },
    { [swift]: { roster: { movement: ['surge-after-enemy-shooting'] } } },
  )
  // A fixed Advance is read from the words alone, as the catalogue index keeps it beside VS Data's facts. The words
  // also add a unit the record does not, so the record must win the units it adds.
  const key = factsKey(fixtureToken(swift))
  const wordedUnit: UnitGeneration = { unit: 'WORDED', trigger: 'kill', shared: false }
  const recordedUnit: UnitGeneration = { unit: 'RECORDED', trigger: 'shooting', shared: true }
  const textFacts: TextFactsByKey = {
    get: (at) =>
      at === key
        ? { ...worded.index.textFacts?.get(key), unitGeneration: [wordedUnit], fixedAdvance: { inches: 6, of: 'unit' } }
        : worded.index.textFacts?.get(at),
  }
  const vsRoster = vsRosterData(
    { release: 'test', rulesVersion: { edition: '11th', update: 'test' }, unavailable: [], points: [], definitions: {} },
    { books: {}, detachments: {}, units: {}, enhancements: {} },
    null,
    () => undefined,
  )
  const loaded: LoadedCatalogue = {
    ...worded,
    index: { ...worded.index, textFacts },
    vsRoster: {
      ...vsRoster,
      facts: {
        'ability:host.runner.swift': { movementTools: [ADVANCE_AND_CHARGE], unitGeneration: [recordedUnit], chargeBonus: 1 },
      },
      abilities: { records: { byId: { swift: 'ability:host.runner.swift' }, bySheet: {} }, names: {} },
    },
  }

  const measured = async () =>
    (
      await measureRosterUnits({
        loaded,
        rules: null,
        data: { catalogueId: 'cat', detachmentIds: [], disposition: null, limit: 2000, units: [{ entryId: 'runner' }] },
        references: { targets: {}, attackers: [] },
        calculate: async () => [],
      })
    )[0]

  it('moves it as its record says over its words, and still by the fixed Advance its words give', async () => {
    const unit = await measured()
    expect([unit?.movementTools, unit?.advanceAndCharge, unit?.fixedAdvance, unit?.chargeBonus]).toEqual([[ADVANCE_AND_CHARGE], true, 6, 1])
  })

  it('adds the units its record says, not the ones its words give', async () => {
    expect((await measured())?.unitGeneration).toEqual([recordedUnit])
  })
})
