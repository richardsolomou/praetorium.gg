import { describe, expect, it } from 'vitest'
import { type EnemyEffect, enemyEffectSlots, enemyEffectWords } from './enemyEffects'

const words = (effect: EnemyEffect, own = true, ownTurn = true) => enemyEffectWords([effect], { own, ownTurn })
const shocked: EnemyEffect = {
  kind: 'change',
  units: 'hit',
  after: 'shooting',
  select: 'one',
  excludedKeywords: ['MONSTER', 'VEHICLE'],
  roll: { min: 4 },
  lasts: 'next-opponent-turn-end',
  changes: { move: -2, advance: -2, charge: -2 },
}

describe('what an ability does to enemy units, in words', () => {
  it('names the turn it ends with as its reader has it', () => {
    const text = 'on a 4+, one unit it hit, not MONSTER or VEHICLE: −2" Move, −2 to Advance and Charge until'
    expect([words(shocked), words(shocked, true, false), words(shocked, false, false)]).toEqual([
      `${text} their next turn ends`,
      `${text} their turn ends`,
      `${text} your turn ends`,
    ])
    expect(words({ ...shocked, roll: undefined, lasts: 'phase', changes: { charge: -1 } })).toBe(
      'one unit it hit, not MONSTER or VEHICLE: −1 to Charge until the phase ends',
    )
  })

  it('says Leadership as better or worse, and Objective Control with its limits', () => {
    const near = (changes: Extract<EnemyEffect, { kind: 'change' }>['changes']) =>
      words({ kind: 'change', units: 'within', withinInches: 6, changes }, false)
    expect([near({ leadership: 1 }), near({ objectiveControl: -1, objectiveControlMin: 1 }), near({ objectiveControlDivisor: 2 })]).toEqual(
      ['your units within 6": Leadership 1 worse', 'your units within 6": −1 OC (never below 1)', 'your units within 6": OC halved'],
    )
  })

  it('says what a unit that Falls Back must do', () => {
    const escape = { kind: 'fall-back', must: 'desperate-escape', engaged: true, asBattleShocked: true, battleShockedModifier: -1 } as const
    const held = { kind: 'fall-back', must: 'remain-stationary', withinInches: 6, unlessTest: 'leadership' } as const
    expect([words(escape), words(held, false)]).toEqual([
      'enemies that Fall Back from it: Desperate Escape tests as if Battle-shocked, −1 if they already are',
      'your units within 6" that would Fall Back: Remain Stationary if they fail a Leadership test',
    ])
  })
})

it('places a change in the phases it still holds in', () => {
  const movement = { phase: 'movement', turn: 'opponent-turn' }
  const charge = { phase: 'charge', turn: 'opponent-turn' }
  const shooting = { phase: 'shooting', turn: 'your-turn' }
  expect(enemyEffectSlots(shocked)).toEqual([shooting, movement, charge])
  // Objective Control counts in the rule's player's own Command phase too, where the change still holds then.
  const weakened = (lasts?: 'next-own-turn' | 'next-own-shooting-phase') =>
    enemyEffectSlots({ kind: 'change', units: 'within', withinInches: 6, lasts, changes: { objectiveControl: -1 } }).map(({ turn }) => turn)
  expect([weakened(), weakened('next-own-shooting-phase'), weakened('next-own-turn')]).toEqual([
    ['opponent-turn', 'your-turn'],
    ['opponent-turn', 'your-turn'],
    ['opponent-turn'],
  ])
  const inTheirs = { ...shocked, units: 'selected', withinInches: 6, after: undefined, lasts: 'turn' } as const
  expect(enemyEffectSlots({ ...inTheirs, when: { phase: 'movement', turn: 'opponent' } })).toEqual([movement, charge])
  // Over before the enemy units move, so it is said only as it is done.
  expect([enemyEffectSlots({ ...shocked, lasts: 'phase' }), enemyEffectSlots({ ...shocked, lasts: 'turn' })]).toEqual([
    [shooting],
    [shooting],
  ])
})
