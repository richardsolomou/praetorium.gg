import { describe, expect, it } from 'vitest'
import type { CombatInput } from './combat'
import { recoverBetweenTurns, type CombatRecovery } from './combatRecovery'

const group = (models: number, wounds: number, character?: true) => ({
  models,
  wounds,
  toughness: 4,
  save: 4,
  invulnerable: null,
  ...(character ? { character } : {}),
})
const target = (...groups: ReturnType<typeof group>[]): CombatInput['target'] => ({ groups, feelNoPain: null })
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

  it('adds the wounds a nearby rule gives each time the named ability activates', () => {
    const beam: CombatRecovery = {
      extra: 'Reanimation Protocols',
      wounds: { dice: 1, sides: 3, bonus: 0 },
      reach: { to: 'aura', withinInches: 3, target: { excluded: [], allowed: [['NECRONS']] } },
    }
    // D3 + D3 is 4 on average, which four lost models take in full but for a roll of 5 or 6.
    expect(recoverBetweenTurns(warriors, lostExactly(4, 10), [unitHeal(1, 3), beam]).meanModels).toBeCloseTo(6 + 32 / 9)
  })

  it('returns Bodyguard models while one stands, and none once only its Leader is left', () => {
    const led = target(group(3, 3), group(1, 4, true))
    const healed = (wounds: number) => {
      const recovered = recoverBetweenTurns(led, lostExactly(wounds, 13), [unitHeal(0, 3, 3)])
      return [recovered.meanModels, recovered.meanWounds]
    }
    // Two bodyguards are destroyed and the third has 1 wound left: it regains 2, then one returns with 1 wound.
    expect(healed(8)).toEqual([3, 8])
    // Every bodyguard is destroyed and the Leader, now a unit of its own, regains the 2 wounds it lost and nothing more.
    expect(healed(11)).toEqual([1, 4])
  })

  it('heals a unit that started the turn damaged no further than it started', () => {
    const wounded = { ...target(group(1, 5)), damage: 2 }
    const step: CombatRecovery = { ...unitHeal(0, 3, 3), heals: 'model' }
    expect(recoverBetweenTurns(wounded, lostExactly(1, 3), [step]).lost).toEqual([1, 0, 0, 0])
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
