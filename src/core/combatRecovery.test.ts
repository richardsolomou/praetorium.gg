import { describe, expect, it } from 'vitest'
import type { CombatInput } from './combat'
import { recoverBetweenTurns, type CombatRecovery } from './combatRecovery'

type Group = CombatInput['target']['groups'][number]
const group = (models: number, wounds: number, extra: Partial<Group> = {}): Group => ({
  models,
  wounds,
  toughness: 4,
  save: 4,
  invulnerable: null,
  ...extra,
})
const target = (...groups: Group[]): CombatInput['target'] => ({ groups, feelNoPain: null })
/** Certainly `wounds` lost from a target of `total` wounds, as a calculation's `damage` gives it. */
const lostExactly = (wounds: number, total: number) => Array.from({ length: total + 1 }, (_, at) => (at === wounds ? 1 : 0))
const ownTurn = { at: 'phase-end', phase: 'command', turn: 'own' } as const
const unitHeal = (dice: number, sides: 3 | 6, bonus = 0): CombatRecovery => ({
  heals: 'unit',
  wounds: { dice, sides, bonus },
  moment: ownTurn,
  reach: { to: 'own' },
  activates: 'Reanimation Protocols',
})

describe('recovery between turns', () => {
  const warriors = target(group(10, 1))

  it('returns D3 of ten one-wound models that lost four, and none with the rule off', () => {
    const recovered = recoverBetweenTurns(warriors, lostExactly(4, 10), [unitHeal(1, 3)])
    const unrecovered = recoverBetweenTurns(warriors, lostExactly(4, 10), [])
    expect(recovered.meanModels).toBeCloseTo(8)
    expect(recovered.lost.slice(0, 5).map((chance) => Number(chance.toFixed(6)))).toEqual([0, 0.333333, 0.333333, 0.333333, 0])
    expect(unrecovered.meanModels).toBe(6)
  })

  it('returns nothing to a unit the attacks destroyed', () => {
    const halfWiped = [0.5, ...Array.from({ length: 9 }, () => 0), 0.5]
    expect(recoverBetweenTurns(warriors, halfWiped, [unitHeal(1, 3)]).lost).toEqual(halfWiped)
  })

  it('adds the wounds a nearby rule gives each time the named ability activates', () => {
    const beam: CombatRecovery = {
      extra: 'Reanimation Protocols',
      wounds: { dice: 1, sides: 3, bonus: 0 },
      reach: { to: 'aura', withinInches: 3, target: { excluded: [], allowed: [['NECRONS']] } },
    }
    // D3 + D3 is 4 on average, which four lost models take in full but for a roll of 5 or 6.
    expect(recoverBetweenTurns(warriors, lostExactly(4, 10), [unitHeal(1, 3), beam]).meanModels).toBeCloseTo(6 + 32 / 9)
    // Two distinct auras each adding 1 both count: 3 wounds return of the 4 lost.
    const plusOne = (withinInches: number): CombatRecovery => ({
      extra: 'Reanimation Protocols',
      wounds: { dice: 0, sides: 3, bonus: 1 },
      reach: { to: 'aura', withinInches, target: { excluded: [], allowed: [['NECRONS']] } },
    })
    expect(recoverBetweenTurns(warriors, lostExactly(4, 10), [unitHeal(0, 3, 1), plusOne(3), plusOne(6)]).meanModels).toBe(9)
  })

  it('adds a once-per-round wound to the first activation alone', () => {
    // A Nanoscarab Projector's wound joins the Orb's activation at the end of the enemy's turn, not Reanimation Protocols' too.
    const projector: CombatRecovery = {
      extra: 'Reanimation Protocols',
      wounds: { dice: 0, sides: 3, bonus: 1 },
      reach: { to: 'aura', withinInches: 3, target: { excluded: [], allowed: [['NECRONS']] } },
      oncePerRound: true,
    }
    const orb: CombatRecovery = { ...unitHeal(0, 3, 1), moment: { at: 'phase-end', phase: 'any', turn: 'any' }, oncePerBattle: true }
    expect(recoverBetweenTurns(warriors, lostExactly(5, 10), [unitHeal(0, 3, 1), orb, projector]).meanModels).toBe(8)
  })

  it('adds a wound to every activation of the ability it names, and none to another ability’s', () => {
    const each = (extra: string): CombatRecovery => ({
      extra,
      wounds: { dice: 0, sides: 3, bonus: 1 },
      reach: { to: 'aura', withinInches: 3, target: { excluded: [], allowed: [['NECRONS']] } },
    })
    const orb: CombatRecovery = { ...unitHeal(0, 3, 1), moment: { at: 'phase-end', phase: 'any', turn: 'any' }, oncePerBattle: true }
    // Reanimation Protocols and the Orb each heal 1 and 1 more of the six lost; the Living Metal wound joins neither.
    const healed = recoverBetweenTurns(warriors, lostExactly(6, 10), [
      unitHeal(0, 3, 1),
      orb,
      each('Reanimation Protocols'),
      each('Living Metal'),
    ])
    expect(healed.meanModels).toBe(8)
  })

  it('returns Bodyguard models while one stands, and none once only its Leader is left', () => {
    const led = target(group(3, 3), group(1, 4, { character: true }))
    const healed = (wounds: number) => {
      const recovered = recoverBetweenTurns(led, lostExactly(wounds, 13), [unitHeal(0, 3, 3)])
      return [recovered.meanModels, recovered.meanWounds]
    }
    // Two bodyguards are destroyed and the third has 1 wound left: it regains 2, then one returns with 1 wound.
    expect(healed(8)).toEqual([3, 8])
    // Every bodyguard is destroyed and the Leader, now a unit of its own, regains the 2 wounds it lost and nothing more.
    expect(healed(11)).toEqual([1, 4])
  })

  it.each(['unit', 'model'] as const)('heals a Leader that started damaged no further than it started: %s heal', (heals) => {
    // The Leader started 2 wounds down; its three bodyguards and 1 more of its wounds are lost.
    const led = target(group(3, 3), group(1, 4, { character: true, damage: 2 }))
    const recovered = recoverBetweenTurns(led, lostExactly(10, 11), [{ ...unitHeal(0, 3, 3), heals }])
    expect([recovered.meanModels, recovered.meanWounds]).toEqual([1, 2])
  })

  it('heals through a Leader’s rule only while that Leader stands', () => {
    const led = target(
      group(5, 1, { unit: 'Warriors' }),
      group(1, 4, { character: true, unit: 'Technomancer' }),
      group(1, 5, { character: true, unit: 'Overlord' }),
    )
    const repair = (source: string): CombatRecovery => ({ ...unitHeal(0, 3, 3), heals: 'model', source })
    // The Warriors and the Technomancer are destroyed, and the Overlord has lost 2 wounds.
    const after = (source: string) => recoverBetweenTurns(led, lostExactly(11, 14), [repair(source)]).meanWounds
    expect([after('Technomancer'), after('Overlord')]).toEqual([3, 5])
    // A Technomancer still behind a damaged bodyguard repairs it.
    const wraiths = target(group(3, 3, { unit: 'Wraiths' }), group(1, 4, { character: true, unit: 'Technomancer' }))
    expect(recoverBetweenTurns(wraiths, lostExactly(4, 13), [repair('Technomancer')]).meanWounds).toBe(10)
    // A unit of one member names none of its groups, so its own rule holds.
    expect(recoverBetweenTurns(target(group(1, 5)), lostExactly(2, 5), [repair('Technomancer')]).meanWounds).toBe(5)
  })

  it('returns no model through a heal of one model alone', () => {
    const destroyers = target(group(3, 3))
    const repair: CombatRecovery = {
      heals: 'model',
      wounds: { dice: 1, sides: 6, bonus: 0 },
      moment: { at: 'phase-end', phase: 'movement', turn: 'own' },
      reach: { to: 'selected', withinInches: 6, target: { excluded: [], allowed: [['NECRONS']] } },
    }
    // One destroyer is destroyed and the next has lost 1 wound, which is all a model's heal restores.
    const recovered = recoverBetweenTurns(destroyers, lostExactly(4, 9), [repair])
    expect([recovered.meanModels, recovered.meanWounds].map((mean) => Number(mean.toFixed(6)))).toEqual([2, 6])
  })
})
