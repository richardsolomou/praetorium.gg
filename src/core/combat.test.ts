import { describe, expect, it } from 'vitest'
import {
  calculateCombat,
  calculateCombatSequence,
  combatOpenings,
  combatSchema,
  diceExpression,
  reachesTarget,
  woundTarget,
  type CombatInput,
} from './combat'
import { attackSequence, sampleCombat } from './combatReference.fixtures'

const input = (): CombatInput => ({
  target: { groups: [{ models: 5, toughness: 4, save: 7, invulnerable: null, wounds: 2 }], feelNoPain: null },
  weapons: [
    {
      count: 1,
      attacks: { dice: 0, sides: 6, bonus: 1 },
      skill: 3,
      strength: 4,
      ap: 0,
      damage: { dice: 0, sides: 6, bonus: 3 },
      torrent: false,
      lethal: false,
      sustained: 0,
      devastating: false,
      criticalWound: 6,
      twinLinked: false,
      ignoresCover: false,
      psychic: false,
      blast: 0,
      rapidFire: 0,
      melta: 0,
      heavy: false,
      lance: false,
    },
  ],
  options: {
    phase: 'ranged',
    cover: false,
    halfRange: false,
    heavy: false,
    charged: false,
    hitModifier: 0,
    woundModifier: 0,
    hitReroll: 'none',
    woundReroll: 'none',
    lethal: true,
  },
})

function rolls(...values: number[]) {
  let at = 0
  return () => {
    const value = values[at++]
    if (value === undefined) throw new Error('Unexpected dice roll')
    return (value - 0.5) / 6
  }
}

describe('combat', () => {
  describe('indirect shooting', () => {
    const indirect = () => {
      const scenario = input()
      Object.assign(scenario.weapons[0]!, { indirectFire: true, damage: { dice: 0, sides: 6, bonus: 1 } })
      return scenario
    }
    it.each(['unobserved', 'spotted'] as const)(
      'enforces the unmodified hit floor for %s fire before critical hits and modifiers',
      (mode) => {
        const scenario = indirect()
        scenario.options.indirectFire = mode
        scenario.options.hitModifier = 1
        Object.assign(scenario.weapons[0]!, { skill: 2, criticalHit: 2 })
        expect([1, 2, 3, 4, 5, 6].map((hit) => attackSequence(scenario, rolls(hit, 6, 1)).damage)).toEqual(
          mode === 'spotted' ? [0, 0, 0, 1, 1, 1] : [0, 0, 0, 0, 0, 1],
        )
      },
    )
    it.each(['options', 'weapon'] as const)('disables hit rerolls granted by %s', (source) => {
      const scenario = indirect()
      scenario.options.indirectFire = 'spotted'
      if (source === 'options') scenario.options.hitReroll = 'failed'
      else scenario.weapons[0]!.hitReroll = 'failed'
      expect(attackSequence(scenario, rolls(1)).damage).toBe(0)
    })
    it('applies cover as well as the minimum unmodified hit roll', () => {
      const scenario = indirect()
      scenario.options.indirectFire = 'spotted'
      scenario.weapons[0]!.skill = 4
      expect(attackSequence(scenario, rolls(4)).damage).toBe(0)
    })
    it.each(['ignoresCover', 'psychic'] as const)('honours %s when resolving indirect cover', (ability) => {
      const scenario = indirect()
      scenario.options.indirectFire = 'spotted'
      Object.assign(scenario.weapons[0]!, { skill: 4, [ability]: true })
      expect(attackSequence(scenario, rolls(4, 6, 1)).damage).toBe(1)
    })
    it('does not let psychic attacks ignore the unmodified hit floor', () => {
      const scenario = indirect()
      scenario.options.indirectFire = 'unobserved'
      Object.assign(scenario.weapons[0]!, { psychic: true, criticalHit: 4, ignoreHitModifiers: true })
      expect(attackSequence(scenario, rolls(5)).damage).toBe(0)
    })
    it('keeps ordinary weapons direct and allows their hit rerolls', () => {
      const scenario = indirect()
      scenario.options.indirectFire = 'unobserved'
      scenario.options.hitReroll = 'failed'
      scenario.weapons[0]!.indirectFire = false
      expect(attackSequence(scenario, rolls(1, 3, 6, 1)).damage).toBe(1)
    })
    it('allows an indirect-capable weapon to fire directly', () => {
      const scenario = indirect()
      scenario.options.indirectFire = 'direct'
      expect(attackSequence(scenario, rolls(3, 6, 1)).damage).toBe(1)
    })
    it('does not apply shooting restrictions to melee', () => {
      const scenario = indirect()
      Object.assign(scenario.options, { phase: 'melee', indirectFire: 'unobserved' })
      expect(attackSequence(scenario, rolls(3, 6, 1)).damage).toBe(1)
    })
  })

  it('rolls Sustained Hits separately for every critical hit without making extra hits lethal', () => {
    const scenario = input()
    Object.assign(scenario.target.groups[0]!, { models: 10, wounds: 1 })
    Object.assign(scenario.weapons[0]!, {
      attacks: { dice: 0, sides: 6, bonus: 2 },
      lethal: true,
      sustained: { dice: 1, sides: 3, bonus: 0 },
      damage: { dice: 0, sides: 6, bonus: 1 },
    })
    expect(attackSequence(scenario, rolls(6, 1, 4, 6, 6, 1, 4, 4, 1, 1, 1, 1, 1))).toEqual({ damage: 5, killed: 5 })
  })
  it('does not roll variable Sustained Hits on a normal hit', () => {
    const scenario = input()
    scenario.weapons[0]!.sustained = { dice: 1, sides: 3, bonus: 0 }
    expect(attackSequence(scenario, rolls(3, 4, 1)).damage).toBe(2)
  })
  it.each([false, true])('rolls Rapid Fire per weapon only at half range (%s)', (halfRange) => {
    const scenario = input()
    scenario.options.halfRange = halfRange
    Object.assign(scenario.weapons[0]!, { rapidFire: { dice: 1, sides: 3, bonus: 0 }, torrent: true })
    expect(
      attackSequence(scenario, rolls(...(halfRange ? [1] : []), 4, ...(halfRange ? [4] : []), 1, ...(halfRange ? [1] : []))).killed,
    ).toBe(halfRange ? 2 : 1)
  })
  describe('distance to the target', () => {
    const rapidFire = (options: Partial<CombatInput['options']>) => {
      const scenario = input()
      Object.assign(scenario.weapons[0]!, { range: 24, rapidFire: { dice: 1, sides: 3, bonus: 0 }, torrent: true })
      Object.assign(scenario.options, options)
      return calculateCombat(scenario).meanDamage
    }
    it('leaves out a weapon that cannot reach the target', () => expect(rapidFire({ distance: 25 })).toBe(0))
    it('leaves out every weapon farther away than the target can be targeted from', () => {
      expect(rapidFire({ distance: 19, targetableWithin: 18 })).toBe(0)
      expect(rapidFire({ distance: 18, targetableWithin: 18 })).toBe(rapidFire({ distance: 18 }))
      expect(rapidFire({ targetableWithin: 18 })).toBe(rapidFire({}))
    })
    it('leaves the target alone past the range of the attacks its mortal wounds come with, but not of ones apart', () => {
      const outcomes = [{ min: 1, max: 6, damage: { dice: 0, sides: 6 as const, bonus: 1 } }]
      const reached = (ability: object) => {
        const scenario = input()
        Object.assign(scenario.weapons[0]!, { range: 24 })
        Object.assign(scenario.options, { distance: 30 })
        return reachesTarget({ ...scenario, mortalWounds: [{ timing: 'after', rolls: 1, outcomes, ...ability }] })
      }
      expect([reached({ withAttacks: true, range: 24 }), reached({ withAttacks: true, range: 48 }), reached({})]).toEqual([
        false,
        true,
        true,
      ])
    })
    it("applies half-range abilities within half the weapon's own range", () =>
      expect(rapidFire({ distance: 12 })).toBe(rapidFire({ halfRange: true })))
    it("withholds half-range abilities beyond half the weapon's own range", () =>
      expect(rapidFire({ distance: 13 })).toBe(rapidFire({ halfRange: false })))
  })
  it('caps the mortal wounds every roll of one ability inflicts together', () => {
    const scenario = input()
    scenario.weapons = []
    scenario.mortalWounds = [
      { timing: 'before', rolls: 3, limit: 1, outcomes: [{ min: 2, max: 6, damage: { dice: 0, sides: 6, bonus: 1 } }] },
    ]
    expect(calculateCombat(scenario).meanDamage).toBeCloseTo(1 - 1 / 6 ** 3, 12)
  })
  it('keeps the odds whole when the rolls cannot reach the mortal wound cap', () => {
    const scenario = input()
    scenario.weapons = []
    scenario.mortalWounds = [
      { timing: 'before', rolls: 1, limit: 6, outcomes: [{ min: 3, max: 6, damage: { dice: 0, sides: 6, bonus: 1 } }] },
    ]
    expect(calculateCombat(scenario).meanDamage).toBeCloseTo(4 / 6, 12)
  })
  it('counts Cleave attacks from the original target size throughout the attack sequence', () => {
    const scenario = input()
    Object.assign(scenario.target.groups[0]!, { models: 5, wounds: 1 })
    Object.assign(scenario.weapons[0]!, { count: 2, cleave: 1, torrent: true })
    expect(attackSequence(scenario, rolls(4, 4, 4, 4, 1, 1, 1, 1)).killed).toBe(4)
  })
  it('bounds work using maximum variable extra hits', () => {
    const scenario = input()
    Object.assign(scenario.weapons[0]!, {
      count: 100,
      attacks: { dice: 0, sides: 6, bonus: 10 },
      sustained: { dice: 10, sides: 6, bonus: 100 },
    })
    expect(() => calculateCombat(scenario)).toThrow('too large')
  })
  it('rerolls a damage roll of one once before applying prevention', () => {
    const scenario = input()
    scenario.weapons[0]!.damage = { dice: 1, sides: 6, bonus: 0 }
    scenario.weapons[0]!.damageReroll = 'ones'
    scenario.target.groups[0]!.wounds = 8
    scenario.target.damageReduction = 1
    expect(attackSequence(scenario, rolls(3, 4, 1, 1, 4))).toEqual({ damage: 3, killed: 0 })
  })
  it('keeps a second damage roll of one', () => {
    const scenario = input()
    scenario.weapons[0]!.damage = { dice: 1, sides: 6, bonus: 0 }
    scenario.weapons[0]!.damageReroll = 'ones'
    expect(attackSequence(scenario, rolls(3, 4, 1, 1, 1))).toEqual({ damage: 1, killed: 0 })
  })
  const freeDamageReroll = () => {
    const scenario = input()
    scenario.weapons[0]!.damage = { dice: 1, sides: 6, bonus: 0 }
    scenario.weapons[0]!.damageReroll = 'any'
    scenario.target.groups[0]!.wounds = 3
    return scenario
  }
  it('keeps a free damage roll that destroys the model', () =>
    expect(attackSequence(freeDamageReroll(), rolls(3, 4, 1, 3))).toEqual({ damage: 3, killed: 1 }))
  it('re-rolls a free damage roll below what a fresh roll takes off the model', () =>
    expect(attackSequence(freeDamageReroll(), rolls(3, 4, 1, 2, 5))).toEqual({ damage: 3, killed: 1 }))
  it('spills separate mortal wounds across models before ordinary attacks', () => {
    const scenario = input()
    scenario.mortalWounds = [{ timing: 'before', rolls: 1, outcomes: [{ min: 2, max: 6, damage: { dice: 0, sides: 6, bonus: 3 } }] }]
    expect(attackSequence(scenario, rolls(2, 3, 4, 1))).toEqual({ damage: 4, killed: 2 })
  })
  it('resolves after-attack mortal wounds after discarding normal overkill', () => {
    const scenario = input()
    scenario.mortalWounds = [{ timing: 'after', rolls: 1, outcomes: [{ min: 2, max: 6, damage: { dice: 0, sides: 6, bonus: 3 } }] }]
    expect(attackSequence(scenario, rolls(3, 4, 1, 2))).toEqual({ damage: 5, killed: 2 })
  })
  it('does not apply saves or damage reduction to separate mortal wounds', () => {
    const scenario = input()
    scenario.weapons = []
    scenario.target.groups[0]!.invulnerable = 2
    Object.assign(scenario.target, { damageReduction: 2, damageDivisor: 2 })
    scenario.mortalWounds = [{ timing: 'before', rolls: 1, outcomes: [{ min: 2, max: 6, damage: { dice: 0, sides: 6, bonus: 3 } }] }]
    expect(attackSequence(scenario, rolls(2))).toEqual({ damage: 3, killed: 1 })
  })
  it('uses mortal-only FNP on separate mortal wounds', () => {
    const scenario = input()
    scenario.weapons = []
    scenario.target.mortalFeelNoPain = 4
    scenario.mortalWounds = [{ timing: 'before', rolls: 1, outcomes: [{ min: 2, max: 6, damage: { dice: 0, sides: 6, bonus: 3 } }] }]
    expect(attackSequence(scenario, rolls(2, 3, 4, 5))).toEqual({ damage: 1, killed: 0 })
  })
  it('keeps mortal-only FNP out of normal weapon damage', () => {
    const scenario = input()
    scenario.target.mortalFeelNoPain = 2
    expect(attackSequence(scenario, rolls(3, 4, 1))).toEqual({ damage: 2, killed: 1 })
  })
  it('uses mortal-only FNP on devastating wounds without spilling over', () => {
    const scenario = input()
    scenario.target.mortalFeelNoPain = 4
    scenario.weapons[0]!.devastating = true
    expect(attackSequence(scenario, rolls(3, 6, 3, 3, 3))).toEqual({ damage: 2, killed: 1 })
  })
  it('matches the independent mean for an activated 2+ D3 mortal ability', () => {
    const scenario = input()
    scenario.weapons = []
    scenario.mortalWounds = [{ timing: 'before', rolls: 1, outcomes: [{ min: 2, max: 6, damage: { dice: 1, sides: 3, bonus: 0 } }] }]
    expect(calculateCombat(scenario).meanDamage).toBeCloseTo(5 / 3, 12)
  })
  it('rejects overlapping mortal-wound outcomes', () => {
    const scenario = input()
    scenario.mortalWounds = [
      {
        timing: 'before',
        rolls: 1,
        outcomes: [
          { min: 2, max: 5, damage: { dice: 0, sides: 6, bonus: 1 } },
          { min: 5, max: 6, damage: { dice: 0, sides: 6, bonus: 2 } },
        ],
      },
    ]
    expect(() => calculateCombat(scenario)).toThrow()
  })
  it('stops counting separate mortal wounds once the target is destroyed', () => {
    const scenario = input()
    scenario.target.feelNoPain = 5
    scenario.mortalWounds = [{ timing: 'before', rolls: 100, outcomes: [{ min: 1, max: 6, damage: { dice: 10, sides: 6, bonus: 100 } }] }]
    expect(calculateCombat(scenario).wipe).toBeCloseTo(1, 10)
  })
  it('psychic attacks ignore a worsened ballistic skill', () => {
    const scenario = input()
    Object.assign(scenario.weapons[0]!, { psychic: true, skill: 4, baseSkill: 3 })
    expect(attackSequence(scenario, rolls(3, 4, 1)).damage).toBe(2)
  })
  it('psychic melee attacks still use their modified weapon skill', () => {
    const scenario = input()
    scenario.options.phase = 'melee'
    Object.assign(scenario.weapons[0]!, { psychic: true, skill: 4, baseSkill: 3 })
    expect(attackSequence(scenario, rolls(3)).damage).toBe(0)
  })
  it('preserves automatic Anti wounds alongside a lower successful critical threshold', () => {
    const scenario = input()
    Object.assign(scenario.weapons[0]!, { strength: 1, criticalWound: 5, successfulCriticalWound: 4, devastating: true })
    scenario.target.groups[0]!.invulnerable = 2
    expect(attackSequence(scenario, rolls(3, 5)).damage).toBe(2)
  })
  it('ignores negative hit modifiers while retaining a separate positive modifier', () => {
    const scenario = input()
    Object.assign(scenario.options, { hitModifier: 0, psychicHitModifier: 1 })
    Object.assign(scenario.weapons[0]!, { ignoreHitModifiers: true })
    expect(attackSequence(scenario, rolls(2, 4, 1)).damage).toBe(2)
  })
  it('ignores negative wound modifiers while retaining a separate positive modifier', () => {
    const scenario = input()
    Object.assign(scenario.options, { woundModifier: 0, positiveWoundModifier: 1 })
    Object.assign(scenario.weapons[0]!, { ignoreWoundModifiers: true })
    expect(attackSequence(scenario, rolls(3, 3, 1)).damage).toBe(2)
  })
  it('ignores worsening skill and cover together', () => {
    const scenario = input()
    scenario.options.cover = true
    Object.assign(scenario.weapons[0]!, { skill: 5, baseSkill: 3, ignoreSkillModifiers: true })
    expect(attackSequence(scenario, rolls(3, 4, 1)).damage).toBe(2)
  })
  it('does not worsen an improved skill when ignoring modifiers', () => {
    const scenario = input()
    Object.assign(scenario.weapons[0]!, { skill: 2, baseSkill: 3, ignoreSkillModifiers: true })
    expect(attackSequence(scenario, rolls(2, 4, 1)).damage).toBe(2)
  })
  it('does not turn a failed five into a successful-only critical hit', () => {
    const scenario = input()
    Object.assign(scenario.weapons[0]!, { skill: 6, successfulCriticalHit: 5, lethal: true })
    expect(attackSequence(scenario, rolls(5)).damage).toBe(0)
  })
  it('an unconditional critical threshold makes a five hit automatically', () => {
    const scenario = input()
    Object.assign(scenario.weapons[0]!, { skill: 6, criticalHit: 5, lethal: true })
    expect(attackSequence(scenario, rolls(5, 2)).killed).toBe(1)
  })
  it('rerolls failed fives before assigning successful-only critical hits', () => {
    const scenario = input()
    Object.assign(scenario.weapons[0]!, { skill: 6, successfulCriticalHit: 5, lethal: true, hitReroll: 'failed' })
    expect(attackSequence(scenario, rolls(5, 6, 2)).killed).toBe(1)
  })
  it('does not turn a failed five into a successful-only critical wound', () => {
    const scenario = input()
    Object.assign(scenario.weapons[0]!, { strength: 1, criticalWound: 6, successfulCriticalWound: 5, devastating: true })
    expect(attackSequence(scenario, rolls(3, 5)).damage).toBe(0)
  })
  it('keeps automatic lethal wounds from becoming critical wounds', () => {
    const scenario = input()
    scenario.target.groups[0]!.save = 2
    Object.assign(scenario.weapons[0]!, { lethal: true, criticalWound: 6, successfulCriticalWound: 5, devastating: true })
    expect(attackSequence(scenario, rolls(6, 2)).damage).toBe(0)
  })
  it('all successful hits being critical does not apply to Torrent', () => {
    const scenario = input()
    Object.assign(scenario.weapons[0]!, { torrent: true, allHitsCritical: true, lethal: true })
    expect(attackSequence(scenario, rolls(1)).damage).toBe(0)
  })
  it('halves damage before reduction and rounds up before prevention', () => {
    const scenario = input()
    scenario.target.groups[0]!.wounds = 10
    Object.assign(scenario.target, { damageDivisor: 2, damageReduction: 1, feelNoPain: 5 })
    scenario.weapons[0]!.damage.bonus = 7
    expect(attackSequence(scenario, rolls(3, 4, 2, 5, 4, 4)).damage).toBe(2)
  })
  it.each([
    [4, 1],
    [5, 0],
  ])('strength %i applies the stronger-attack penalty only when needed', (strength, damage) => {
    const scenario = input()
    Object.assign(scenario.weapons[0]!, { strength, strongerWoundModifier: -1, damage: { dice: 0, sides: 6, bonus: 1 } })
    expect(attackSequence(scenario, rolls(3, strength === 4 ? 4 : 3, ...(damage ? [1] : []))).damage).toBe(damage)
  })
  it.each([
    [3, 4, 1],
    [4, 3, 1],
    [5, 2, 0],
  ])('applies a not-stronger wound bonus for Strength %i', (strength, wound, damage) => {
    const scenario = input()
    Object.assign(scenario.weapons[0]!, { strength, notStrongerWoundModifier: 1, damage: { dice: 0, sides: 6, bonus: 1 } })
    expect(attackSequence(scenario, rolls(3, wound, ...(damage ? [1] : []))).damage).toBe(damage)
  })
  it.each([
    [4, 0],
    [6, 2],
  ])('a wound roll of %i applies critical AP only to a critical wound', (wound, damage) => {
    const scenario = input()
    scenario.target.groups[0]!.save = 3
    scenario.weapons[0]!.criticalAp = -1
    expect(attackSequence(scenario, rolls(3, wound, 3)).damage).toBe(damage)
  })
  it('combines scoped and global hit modifiers before capping', () => {
    const scenario = input()
    scenario.options.hitModifier = 2
    scenario.weapons[0]!.hitModifier = -1
    expect(attackSequence(scenario, rolls(2, 4, 1)).killed).toBe(1)
  })
  it('starts damage allocation on the already wounded model without spilling', () => {
    const scenario = input()
    scenario.target.damage = 1
    scenario.weapons[0]!.attacks.bonus = 2
    expect(attackSequence(scenario, rolls(3, 4, 3, 4, 2, 2))).toEqual({ damage: 3, killed: 2 })
  })
  it('bounds the damage distribution by remaining wounds', () => {
    const scenario = input()
    scenario.target.groups[0]!.models = 1
    scenario.target.damage = 1
    expect(calculateCombat(scenario).damage).toHaveLength(2)
  })
  it('rejects a front model with no wounds remaining', () => {
    const scenario = input()
    scenario.target.damage = 2
    expect(() => calculateCombat(scenario)).toThrow('at least one wound')
  })
  it('reduces each damage packet before damage prevention', () => {
    const scenario = input()
    scenario.target.damageReduction = 2
    scenario.target.feelNoPain = 5
    expect(attackSequence(scenario, rolls(3, 4, 2, 4))).toEqual({ damage: 1, killed: 0 })
  })
  it('damage reduction cannot reduce a positive packet below one', () => {
    const scenario = input()
    scenario.target.damageReduction = 5
    expect(attackSequence(scenario, rolls(3, 4, 2))).toEqual({ damage: 1, killed: 0 })
  })
  it('damage reduction does not turn zero damage into a wound', () => {
    const scenario = input()
    scenario.target.damageReduction = 1
    scenario.weapons[0]!.damage.bonus = 0
    expect(attackSequence(scenario, rolls(3, 4, 2))).toEqual({ damage: 0, killed: 0 })
  })
  it.each([
    ['2D6+3', { dice: 2, sides: 6, bonus: 3 }],
    ['D3', { dice: 1, sides: 3, bonus: 0 }],
    ['4', { dice: 0, sides: 6, bonus: 4 }],
    ['2D6+oops', null],
    ['999D6', null],
    ['*', null],
    ['-1', null],
  ])('parses the complete dice expression %s', (value, expected) => expect(diceExpression(value)).toEqual(expected))
  it.each([
    [8, 4, 2],
    [5, 4, 3],
    [4, 4, 4],
    [3, 4, 5],
    [2, 4, 6],
  ])('strength %i against toughness %i needs %i', (strength, toughness, result) => expect(woundTarget(strength, toughness)).toBe(result))
  it('discards damage beyond the wounds remaining on one model', () => {
    expect(attackSequence(input(), rolls(3, 4, 2))).toEqual({ damage: 2, killed: 1 })
  })
  it('allocates the next attack to the already wounded model', () => {
    const scenario = input()
    scenario.weapons[0]!.attacks.bonus = 3
    scenario.weapons[0]!.damage.bonus = 1
    expect(attackSequence(scenario, rolls(3, 4, 3, 4, 3, 4, 2, 2, 2))).toEqual({ damage: 3, killed: 1 })
  })
  it('uses an invulnerable save when AP defeats armour', () => {
    const scenario = input()
    scenario.target.groups[0]!.invulnerable = 4
    scenario.weapons[0]!.ap = -4
    expect(attackSequence(scenario, rolls(3, 4, 4)).damage).toBe(0)
  })
  it('cover worsens ballistic skill rather than improving armour', () => {
    const scenario = input()
    scenario.options.cover = true
    expect(attackSequence(scenario, rolls(3)).damage).toBe(0)
  })
  it('cover does not affect melee attacks', () => {
    const scenario = input()
    scenario.options.cover = true
    scenario.options.phase = 'melee'
    expect(attackSequence(scenario, rolls(3, 4, 2)).killed).toBe(1)
  })
  it('ignores cover for a weapon that says so', () => {
    const scenario = input()
    scenario.options.cover = true
    scenario.weapons[0]!.ignoresCover = true
    expect(attackSequence(scenario, rolls(3, 4, 2)).killed).toBe(1)
  })
  it('keeps the cover of a Stealth target against a weapon that ignores cover', () => {
    const meanDamage = (options: { stealth?: boolean }, ignoresCover: boolean) => {
      const scenario = input()
      Object.assign(scenario.options, { cover: true, ...options })
      scenario.weapons[0]!.ignoresCover = ignoresCover
      return calculateCombat(scenario).meanDamage
    }
    expect(meanDamage({ stealth: true }, true)).toBe(meanDamage({}, false))
    expect(meanDamage({}, true)).toBeGreaterThan(meanDamage({ stealth: true }, true))
  })
  it('a torrent hit cannot trigger lethal or sustained hits', () => {
    const scenario = input()
    Object.assign(scenario.weapons[0]!, { torrent: true, lethal: true, sustained: 2 })
    expect(attackSequence(scenario, rolls(1)).damage).toBe(0)
  })
  it("sizes a torrent weapon's work without the sustained hits it cannot score", () => {
    // Six D6 flamers against a leader whose invulnerable save splits the target's saves: with Sustained Hits 2 counted,
    // the estimate went past the MCP tools' cap although the distribution is the one without it.
    const flamers = (sustained: number) => {
      const scenario = input()
      scenario.target.groups = [
        { models: 1, toughness: 4, save: 3, invulnerable: 4, wounds: 5 },
        { models: 9, toughness: 4, save: 3, invulnerable: null, wounds: 2 },
      ]
      Object.assign(scenario.weapons[0]!, {
        count: 6,
        attacks: { dice: 1, sides: 6, bonus: 0 },
        damage: { dice: 0, sides: 6, bonus: 1 },
        torrent: true,
        lethal: true,
        sustained,
      })
      return scenario
    }
    expect(calculateCombat(flamers(2), 5_000_000)).toEqual(calculateCombat(flamers(0), 5_000_000))
  })
  it('extends a target for uncapped means only as far as a torrent weapon can reach without sustained hits', () => {
    // Six D6 Torrent attacks reach at most 36 models; counting Sustained Hits 2 would extend the target to 100, whose
    // work passes this budget, so the uncapped means were dropped although they match the ones without Sustained Hits.
    const flamers = (sustained: number) => {
      const scenario = input()
      scenario.target.groups = [{ models: 10, toughness: 4, save: 3, invulnerable: null, wounds: 2 }]
      Object.assign(scenario.weapons[0]!, {
        count: 6,
        attacks: { dice: 1, sides: 6, bonus: 0 },
        strength: 5,
        ap: -1,
        damage: { dice: 0, sides: 6, bonus: 1 },
        torrent: true,
        devastating: true,
        sustained,
      })
      return scenario
    }
    const result = calculateCombat(flamers(2), 600_000)
    expect(result.uncappedKills).toBeDefined()
    expect(result).toEqual(calculateCombat(flamers(0), 600_000))
  })
  it('extra sustained hits still roll to wound when the original hit is lethal', () => {
    const scenario = input()
    Object.assign(scenario.weapons[0]!, { lethal: true, sustained: 1 })
    expect(attackSequence(scenario, rolls(6, 2, 1)).killed).toBe(1)
  })
  it('anti critical wounds bypass saves through devastating wounds', () => {
    const scenario = input()
    Object.assign(scenario.weapons[0]!, { devastating: true, criticalWound: 4 })
    scenario.target.groups[0]!.invulnerable = 2
    expect(attackSequence(scenario, rolls(3, 4)).killed).toBe(1)
  })
  it('a lethal hit is not a critical wound', () => {
    const scenario = input()
    Object.assign(scenario.weapons[0]!, { devastating: true, lethal: true })
    scenario.target.groups[0]!.invulnerable = 2
    expect(attackSequence(scenario, rolls(6, 2)).damage).toBe(0)
  })
  it('can decline lethal hits to attempt a critical wound', () => {
    const scenario = input()
    scenario.options.lethal = false
    Object.assign(scenario.weapons[0]!, { devastating: true, lethal: true })
    expect(attackSequence(scenario, rolls(6, 6)).killed).toBe(1)
  })
  it('re-rolls a failed wound once for twin-linked', () => {
    const scenario = input()
    scenario.weapons[0]!.twinLinked = true
    expect(attackSequence(scenario, rolls(3, 1, 4, 2)).killed).toBe(1)
  })
  it('an unmodified one still misses with a positive modifier', () => {
    const scenario = input()
    scenario.options.hitModifier = 1
    expect(attackSequence(scenario, rolls(1)).damage).toBe(0)
  })
  it('an unmodified six still hits with a negative modifier', () => {
    const scenario = input()
    scenario.weapons[0]!.skill = 6
    scenario.options.hitModifier = -1
    expect(attackSequence(scenario, rolls(6, 4, 2)).killed).toBe(1)
  })
  it('caps the combined heavy and hit roll bonus at plus one', () => {
    const scenario = input()
    Object.assign(scenario.weapons[0]!, { skill: 4, heavy: true })
    Object.assign(scenario.options, { hitModifier: 1, heavy: true })
    expect(attackSequence(scenario, rolls(2)).damage).toBe(0)
  })
  it('caps stacked penalties only after including a weapon’s Heavy bonus', () => {
    const scenario = input()
    scenario.weapons[0]!.heavy = true
    Object.assign(scenario.options, { hitModifier: -2, heavy: true })
    expect(attackSequence(scenario, rolls(3)).damage).toBe(0)
  })
  it('keeps beneficial Psychic modifiers when ignoring a separate penalty', () => {
    const scenario = input()
    scenario.weapons[0]!.psychic = true
    Object.assign(scenario.options, { hitModifier: 0, psychicHitModifier: 1 })
    expect(attackSequence(scenario, rolls(2, 4, 2)).killed).toBe(1)
  })
  it('applies cover separately from the hit modifier', () => {
    const scenario = input()
    Object.assign(scenario.options, { cover: true, hitModifier: -1 })
    expect(attackSequence(scenario, rolls(4)).damage).toBe(0)
  })
  it('psychic ignores detrimental modifiers while keeping heavy', () => {
    const scenario = input()
    Object.assign(scenario.weapons[0]!, { psychic: true, heavy: true })
    Object.assign(scenario.options, { cover: true, hitModifier: -1, heavy: true })
    expect(attackSequence(scenario, rolls(2, 4, 2)).killed).toBe(1)
  })
  it('blast counts the target models before any weapons attack', () => {
    const scenario = input()
    scenario.weapons[0]!.count = 2
    scenario.weapons[0]!.blast = 1
    expect(attackSequence(scenario, rolls(3, 4, 3, 4, 3, 4, 3, 4, 2, 2, 2, 2)).killed).toBe(4)
  })
  it('melta adds damage at half range', () => {
    const scenario = input()
    scenario.weapons[0]!.damage.bonus = 1
    scenario.weapons[0]!.melta = 2
    scenario.options.halfRange = true
    expect(attackSequence(scenario, rolls(3, 4, 2)).killed).toBe(1)
  })
  it('melta adds no damage beyond half range', () => {
    const scenario = input()
    scenario.weapons[0]!.damage.bonus = 1
    scenario.weapons[0]!.melta = 2
    expect(attackSequence(scenario, rolls(3, 4, 2)).killed).toBe(0)
  })
  it('lance improves the wound roll after a charge in melee', () => {
    const scenario = input()
    Object.assign(scenario.options, { phase: 'melee', charged: true })
    scenario.weapons[0]!.lance = true
    expect(attackSequence(scenario, rolls(3, 3, 2)).killed).toBe(1)
  })
  it('lance does not improve the wound roll without a charge', () => {
    const scenario = input()
    scenario.options.phase = 'melee'
    scenario.weapons[0]!.lance = true
    expect(attackSequence(scenario, rolls(3, 3)).damage).toBe(0)
  })
  it('rolls random attacks once per equipped weapon', () => {
    const scenario = input()
    Object.assign(scenario.weapons[0]!, { count: 2, attacks: { dice: 1, sides: 3, bonus: 0 } })
    expect(attackSequence(scenario, rolls(1, 3, 4, 3, 3, 4, 3, 4, 2, 2, 2)).killed).toBe(3)
  })
  it('rolls random damage for each unsaved attack', () => {
    const scenario = input()
    scenario.weapons[0]!.damage = { dice: 1, sides: 6, bonus: 1 }
    expect(attackSequence(scenario, rolls(3, 4, 2, 1)).killed).toBe(1)
  })
  it('does not re-roll an already re-rolled hit', () => {
    const scenario = input()
    scenario.options.hitReroll = 'failed'
    expect(attackSequence(scenario, rolls(1, 1)).damage).toBe(0)
  })
  it('rolls Feel No Pain for each point of damage before discarding excess', () => {
    const scenario = input()
    scenario.target.feelNoPain = 5
    expect(attackSequence(scenario, rolls(3, 4, 2, 5, 5, 1))).toEqual({ damage: 1, killed: 0 })
  })
  it('does not spill devastating wounds onto another model', () => {
    const scenario = input()
    scenario.weapons[0]!.devastating = true
    expect(attackSequence(scenario, rolls(3, 6))).toEqual({ damage: 2, killed: 1 })
  })
  it('caps wounds lost at the target size', () => {
    const scenario = input()
    scenario.target.groups[0]!.models = 1
    scenario.weapons[0]!.attacks.bonus = 2
    expect(attackSequence(scenario, rolls(3, 4, 3, 4, 2, 2))).toEqual({ damage: 2, killed: 1 })
  })
  it('re-rolls a failed save against the group current when the saves are rolled', () => {
    const scenario = input()
    scenario.target.groups[0]!.save = 4
    scenario.target.saveReroll = 'failed'
    expect(attackSequence(scenario, rolls(3, 4, 2, 5)).damage).toBe(0)
  })
  it('re-rolls only a save of 1 when re-rolling ones', () => {
    const scenario = input()
    scenario.target.groups[0]!.save = 4
    scenario.target.saveReroll = 'ones'
    expect(attackSequence(scenario, rolls(3, 4, 2)).damage).toBe(2)
  })
  describe('mixed allocation groups', () => {
    const group = (overrides: Partial<CombatInput['target']['groups'][number]>) => ({
      models: 1,
      toughness: 4,
      save: 7,
      invulnerable: null,
      wounds: 1,
      ...overrides,
    })
    it('resolves the lowest save rolls against the current group first', () => {
      const scenario = input()
      scenario.target.groups = [group({}), group({ save: 2 })]
      scenario.weapons[0]!.attacks.bonus = 2
      expect(attackSequence(scenario, rolls(3, 4, 3, 4, 6, 1)).killed).toBe(1)
    })
    it('wounds against the highest Toughness among the models on the battlefield', () => {
      const scenario = input()
      scenario.target.groups = [group({}), group({ toughness: 8 })]
      expect(attackSequence(scenario, rolls(3, 5)).damage).toBe(0)
    })
    it('drops to the next highest Toughness once the tougher group is destroyed', () => {
      const scenario = input()
      scenario.target.groups = [group({ toughness: 8 }), group({})]
      scenario.weapons = [{ ...scenario.weapons[0]!, strength: 8 }, scenario.weapons[0]!]
      expect(attackSequence(scenario, rolls(3, 4, 2, 3, 4, 2)).killed).toBe(2)
    })
    it('sizes the damage distribution from every group', () => {
      const scenario = input()
      scenario.target.groups = [group({ models: 2 }), group({ wounds: 3 })]
      expect(calculateCombat(scenario).damage).toHaveLength(6)
    })
  })
  it('calculates an independently derived one-attack kill probability exactly', () => {
    const result = calculateCombat(input())
    expect(result.kills[1]).toBeCloseTo((4 / 6) * (3 / 6), 12)
  })
  it('returns a normalized distribution', () => {
    expect(calculateCombat(input()).kills.reduce((total, weight) => total + weight, 0)).toBeCloseTo(1, 12)
  })
  it('rejects unbounded simulation work', () => {
    const scenario = input()
    scenario.weapons[0]!.count = 1000000
    expect(() => calculateCombat(scenario)).toThrow()
  })
  it('rejects an excessive combined workload even when each characteristic is valid', () => {
    const scenario = input()
    Object.assign(scenario.weapons[0]!, { count: 100, attacks: { dice: 0, sides: 6, bonus: 100 }, devastating: true })
    expect(() => calculateCombat(scenario)).toThrow('This attack is too large to simulate.')
  })
  it('bounds several calculations by one shared budget, telling one the others left no room for from one too large alone', () => {
    const measured = { each: 1_000_000, left: 1_000_000 }
    calculateCombat(input(), measured)
    const one = 1_000_000 - measured.left
    expect(one).toBeGreaterThan(0)
    const shared = { each: one, left: one * 1.5 }
    calculateCombat(input(), shared)
    expect(() => calculateCombat(input(), shared)).toThrow('This attack is too large to simulate.')
    // A refused calculation spends nothing, so what is left still serves a smaller one.
    expect(shared).toEqual({ each: one, left: one * 0.5, exhausted: true })
    const alone = { each: one - 1, left: one * 2 }
    expect(() => calculateCombat(input(), alone)).toThrow('This attack is too large to simulate.')
    expect(alone).toEqual({ each: one - 1, left: one * 2 })
  })
})

describe('Psychic damage prevention', () => {
  it('prevents only Psychic wounds when the conditional buff is active', () => {
    const scenario = input()
    scenario.weapons[0]!.psychic = true
    scenario.target.psychicFeelNoPain = 5
    expect(attackSequence(scenario, rolls(3, 4, 2, 5, 6, 3))).toEqual({ damage: 1, killed: 0 })
  })
  it('does not prevent ordinary wounds with a Psychic-only buff', () => {
    const scenario = input()
    scenario.target.psychicFeelNoPain = 5
    expect(attackSequence(scenario, rolls(3, 4, 2))).toEqual({ damage: 2, killed: 1 })
  })
  it('keeps a stronger unconditional defence against Psychic attacks', () => {
    const scenario = input()
    scenario.weapons[0]!.psychic = true
    scenario.target.feelNoPain = 4
    scenario.target.psychicFeelNoPain = 5
    expect(attackSequence(scenario, rolls(3, 4, 2, 4, 4, 4))).toEqual({ damage: 0, killed: 0 })
  })
})

describe('exact calculation', () => {
  const dice = (bonus: number, count = 0, sides: 3 | 6 = 6) => ({ dice: count, sides, bonus })
  const weapon = (overrides: Partial<CombatInput['weapons'][number]> = {}): CombatInput['weapons'][number] => ({
    ...input().weapons[0]!,
    attacks: dice(2),
    ap: -1,
    damage: dice(1),
    ...overrides,
  })
  const group = (overrides: Partial<CombatInput['target']['groups'][number]> = {}) => ({
    models: 5,
    toughness: 4,
    save: 3,
    invulnerable: null,
    wounds: 2,
    ...overrides,
  })
  const scenario = (
    target: Partial<CombatInput['target']>,
    weapons: CombatInput['weapons'],
    options: Partial<CombatInput['options']> = {},
    mortalWounds?: CombatInput['mortalWounds'],
  ): CombatInput => ({
    target: { groups: [group()], feelNoPain: null, ...target },
    weapons,
    options: { ...input().options, ...options },
    ...(mortalWounds ? { mortalWounds } : {}),
  })
  it.each([
    [
      'Rapid Fire at half range',
      scenario({ groups: [group({ models: 10 })] }, [weapon({ count: 10, attacks: dice(1), rapidFire: 1 })], { halfRange: true }),
    ],
    [
      'variable Sustained Hits with Lethal Hits and re-rolls',
      scenario({ groups: [group({ models: 3, toughness: 5, save: 4 })] }, [
        weapon({
          count: 3,
          attacks: dice(3),
          sustained: dice(0, 1, 3),
          lethal: true,
          hitReroll: 'ones',
          woundReroll: 'failed',
          damage: dice(1, 1, 3),
        }),
      ]),
    ],
    [
      'Devastating Wounds and critical AP against mixed saves',
      scenario({ groups: [group({ models: 2 }), group({ models: 3, save: 5, wounds: 1 })] }, [
        weapon({ count: 4, devastating: true, criticalAp: -2, damage: dice(2) }),
      ]),
    ],
    [
      'critical AP against mixed saves',
      scenario({ groups: [group({ models: 2, save: 2 }), group({ models: 3, save: 4 })] }, [weapon({ count: 6, criticalAp: -1 })]),
    ],
    [
      'mixed Toughness with failed-save re-rolls',
      scenario(
        { groups: [group({ models: 1, toughness: 6, save: 2, invulnerable: 4, wounds: 5 }), group({ models: 4 })], saveReroll: 'failed' },
        [weapon({ count: 5, strength: 5, ap: -2, damage: dice(0, 1) })],
      ),
    ],
    [
      'save re-rolls of one with Feel No Pain and Torrent',
      scenario({ groups: [group({ models: 6 })], saveReroll: 'ones', feelNoPain: 5 }, [
        weapon({ count: 3, attacks: dice(4), damage: dice(2) }),
        weapon({ attacks: dice(0, 2), torrent: true, strength: 5 }),
      ]),
    ],
    [
      'a wounded model with halved and reduced Melta damage',
      scenario(
        { groups: [group({ models: 2, wounds: 6 })], damage: 2, feelNoPain: 5, damageDivisor: 2, damageReduction: 1, mortalFeelNoPain: 4 },
        [weapon({ count: 2, attacks: dice(3), damage: dice(1, 1), devastating: true, damageReroll: 'ones', melta: dice(0, 1, 3) })],
        { halfRange: true },
      ),
    ],
    [
      'separate mortal wounds before and after the attacks',
      scenario(
        { groups: [group({ models: 4, wounds: 3 })], feelNoPain: 6 },
        [weapon({ count: 2, attacks: dice(3), damage: dice(0, 1, 3) })],
        {},
        [
          {
            timing: 'before',
            rolls: 3,
            outcomes: [
              { min: 4, max: 5, damage: dice(1) },
              { min: 6, max: 6, damage: dice(0, 1, 3) },
            ],
          },
          { timing: 'after', rolls: 2, psychic: true, outcomes: [{ min: 2, max: 6, damage: dice(1) }] },
        ],
      ),
    ],
    [
      'spotted indirect fire with Blast, cover, Heavy and Psychic attacks',
      scenario(
        { groups: [group({ models: 10, wounds: 1, save: 5 })] },
        [
          weapon({ count: 2, attacks: dice(0, 1), blast: 1, indirectFire: true, heavy: true, hitModifier: -1, strength: 6 }),
          weapon({ count: 3, psychic: true, baseSkill: 3, skill: 4, ignoreHitModifiers: true }),
        ],
        { indirectFire: 'spotted', cover: true, heavy: true, hitModifier: -1 },
      ),
    ],
    [
      'a charging Lance with Twin-linked Anti and Cleave',
      scenario(
        { groups: [group({ models: 3, toughness: 10, wounds: 8 })] },
        [
          weapon({
            count: 3,
            attacks: dice(4),
            strength: 6,
            ap: -2,
            damage: dice(2),
            lance: true,
            twinLinked: true,
            criticalWound: 4,
            devastating: true,
          }),
          weapon({ count: 3, attacks: dice(1), cleave: 1 }),
        ],
        { phase: 'melee', charged: true },
      ),
    ],
    [
      'successful-only critical thresholds with declined Lethal Hits',
      scenario(
        { groups: [group({ save: 4 })] },
        [
          weapon({ count: 5, successfulCriticalHit: 5, successfulCriticalWound: 5, lethal: true, sustained: 1, devastating: true }),
          weapon({ count: 2, allHitsCritical: true, sustained: 2 }),
        ],
        { lethal: false },
      ),
    ],
  ])('matches the dice-by-dice sequence for %s', (_, matchup) => {
    const exact = calculateCombat(matchup)
    const sampled = sampleCombat(matchup, 60_000)
    const difference = Math.max(
      ...exact.damage.map((weight, lost) => Math.abs(weight - sampled.damage[lost]!)),
      ...exact.kills.map((weight, killed) => Math.abs(weight - sampled.kills[killed]!)),
    )
    expect(difference).toBeLessThan(0.01)
  })
})

/** Every roll sequence of the reference, each D6 or D3 roll taking all six equally likely values. */
function enumerated(scenario: CombatInput) {
  const damage = new Map<number, number>()
  const explore = (prefix: number[]) => {
    let at = 0
    let result: ReturnType<typeof attackSequence> | undefined
    try {
      result = attackSequence(scenario, () => {
        if (at === prefix.length) throw prefix
        return (prefix[at++]! + 0.5) / 6
      })
    } catch (error) {
      if (error !== prefix) throw error
      for (let face = 0; face < 6; face++) explore([...prefix, face])
      return
    }
    damage.set(result.damage, (damage.get(result.damage) ?? 0) + 6 ** -prefix.length)
  }
  explore([])
  return damage
}

describe('exact calculation against every roll sequence', () => {
  const group = (overrides: Partial<CombatInput['target']['groups'][number]>) => ({
    models: 1,
    toughness: 4,
    save: 7,
    invulnerable: null,
    wounds: 1,
    ...overrides,
  })
  const attacks = (bonus: number) => ({ dice: 0, sides: 6 as const, bonus })
  const torrent = (overrides: Partial<CombatInput['weapons'][number]>) => ({
    ...input().weapons[0]!,
    torrent: true,
    strength: 8,
    damage: attacks(1),
    ...overrides,
  })
  it.each([
    [
      'equal ordinary and critical saves against a changing group',
      (scenario: CombatInput) => {
        scenario.target.groups = [group({}), group({ save: 3, models: 2 })]
        scenario.weapons = [torrent({ attacks: attacks(3), criticalWound: 5, criticalAp: -1 })]
      },
    ],
    [
      'failed-save re-rolls judged by the group current when the pool is rolled',
      (scenario: CombatInput) => {
        scenario.target.groups = [group({}), group({ save: 2, models: 2 })]
        scenario.target.saveReroll = 'failed'
        scenario.weapons = [torrent({}), torrent({})]
      },
    ],
    [
      'devastating wounds changing the group before saves',
      (scenario: CombatInput) => {
        scenario.target.groups = [group({ wounds: 2 }), group({ save: 3, wounds: 2 })]
        scenario.target.saveReroll = 'ones'
        scenario.weapons = [torrent({ attacks: attacks(2), devastating: true, criticalWound: 4, damage: attacks(2) })]
      },
    ],
    [
      'wound rolls against the highest Toughness on the battlefield',
      (scenario: CombatInput) => {
        scenario.target.groups = [group({ save: 4 }), group({ toughness: 8, save: 4 })]
        scenario.weapons = [torrent({ strength: 4, attacks: attacks(2) }), torrent({ strength: 4 })]
      },
    ],
    [
      'Sustained Hits and Lethal Hits with re-rolled hit rolls of one',
      (scenario: CombatInput) => {
        scenario.target.groups = [group({ wounds: 3, save: 5 })]
        Object.assign(scenario.weapons[0]!, { skill: 4, lethal: true, sustained: 1, hitReroll: 'ones', damage: attacks(2) })
      },
    ],
    [
      'Feel No Pain on each point of damage beyond the current model',
      (scenario: CombatInput) => {
        scenario.target.groups = [group({ wounds: 2, models: 2, save: 5 })]
        scenario.target.feelNoPain = 5
        scenario.weapons = [torrent({ damage: attacks(3) })]
      },
    ],
    [
      'a Command Re-roll spent on the first weapon to fail a hit roll',
      (scenario: CombatInput) => {
        scenario.target.groups = [group({ wounds: 3 })]
        scenario.options.commandReroll = 'hit'
        const weapon = scenario.weapons[0]!
        scenario.weapons = [
          { ...weapon, skill: 4, damage: attacks(1) },
          { ...weapon, skill: 2, damage: attacks(2) },
        ]
      },
    ],
    [
      'a Command Re-roll on a wound roll among Sustained Hits and Lethal Hits',
      (scenario: CombatInput) => {
        scenario.target.groups = [group({ wounds: 3, save: 5 })]
        scenario.options.commandReroll = 'wound'
        Object.assign(scenario.weapons[0]!, { skill: 4, lethal: true, sustained: 1, damage: attacks(1) })
      },
    ],
    [
      'a Command Re-roll on a save that save re-rolls of one left alone',
      (scenario: CombatInput) => {
        scenario.target.groups = [group({ models: 2, wounds: 2, save: 4 })]
        scenario.target.saveReroll = 'ones'
        scenario.options.commandReroll = 'save'
        scenario.weapons = [torrent({ attacks: attacks(2) })]
      },
    ],
    [
      'a free damage re-roll judged by the wounds the current model has left',
      (scenario: CombatInput) => {
        scenario.target.groups = [group({ models: 2, wounds: 4 })]
        scenario.target.damage = 2
        scenario.weapons = [torrent({ damage: { dice: 1, sides: 6, bonus: 0 }, damageReroll: 'any' })]
      },
    ],
    [
      'a hit roll changed to an unmodified 6 by the first weapon to miss, with Lethal and Sustained Hits',
      (scenario: CombatInput) => {
        scenario.target.groups = [group({ wounds: 3, save: 5 })]
        const weapon = scenario.weapons[0]!
        scenario.weapons = [
          { ...weapon, skill: 4, lethal: true, sustained: 1, damage: attacks(1), unmodifiedSix: 'hit' },
          { ...weapon, skill: 2, damage: attacks(2), unmodifiedSix: 'hit' },
        ]
      },
    ],
    [
      'a wound roll changed to an unmodified 6 with Devastating Wounds',
      (scenario: CombatInput) => {
        scenario.target.groups = [group({ wounds: 3, save: 3 })]
        Object.assign(scenario.weapons[0]!, {
          torrent: true,
          attacks: attacks(2),
          devastating: true,
          damage: attacks(2),
          unmodifiedSix: 'wound',
        })
      },
    ],
    [
      'a Command Re-roll on an Attacks roll below its average',
      (scenario: CombatInput) => {
        scenario.target.groups = [group({ models: 3 })]
        scenario.options.commandReroll = 'attacks'
        scenario.weapons = [torrent({ attacks: { dice: 1, sides: 3, bonus: 0 } })]
      },
    ],
    [
      'one hit and one wound re-roll spent across weapons among Sustained Hits',
      (scenario: CombatInput) => {
        scenario.target.groups = [group({ wounds: 3 })]
        scenario.options.singleRerolls = ['hit', 'wound']
        const weapon = scenario.weapons[0]!
        scenario.weapons = [{ ...weapon, skill: 4, sustained: 1, damage: attacks(1) }, torrent({ strength: 4, damage: attacks(2) })]
      },
    ],
    [
      'single-die hit and wound re-rolls with a Command Re-roll on the save',
      (scenario: CombatInput) => {
        scenario.target.groups = [group({ wounds: 2, save: 4 })]
        scenario.options.singleRerolls = ['hit', 'wound']
        scenario.options.commandReroll = 'save'
        Object.assign(scenario.weapons[0]!, { attacks: attacks(2), skill: 4, lethal: true, damage: attacks(1) })
      },
    ],
    [
      'a single-die hit re-roll beside a Command Re-roll on a hit roll',
      (scenario: CombatInput) => {
        scenario.target.groups = [group({ wounds: 3 })]
        scenario.options.singleRerolls = ['hit']
        scenario.options.commandReroll = 'hit'
        Object.assign(scenario.weapons[0]!, { attacks: attacks(2), skill: 4, damage: attacks(1) })
      },
    ],
    [
      'one damage re-roll spent across weapons on the first roll a fresh roll beats',
      (scenario: CombatInput) => {
        scenario.target.groups = [group({ models: 2, wounds: 4 })]
        scenario.target.damage = 1
        scenario.options.singleRerolls = ['damage']
        scenario.weapons = [torrent({ damage: { dice: 1, sides: 3, bonus: 0 } }), torrent({ damage: { dice: 1, sides: 3, bonus: 1 } })]
      },
    ],
    [
      'one damage re-roll beside re-rolled damage rolls of one and a hit re-roll, with Devastating Wounds',
      (scenario: CombatInput) => {
        scenario.target.groups = [group({ wounds: 3, save: 4 })]
        scenario.options.singleRerolls = ['hit', 'damage']
        Object.assign(scenario.weapons[0]!, {
          skill: 4,
          strength: 8,
          devastating: true,
          criticalWound: 4,
          damage: { dice: 1, sides: 6, bonus: 0 },
          damageReroll: 'ones',
        })
      },
    ],
  ])(
    'matches %s',
    (_, arrange) => {
      const scenario = input()
      arrange(scenario)
      const expected = enumerated(scenario)
      const exact = calculateCombat(scenario).damage
      // Summing thousands of sequence weights drifts by about 1e-12; a missed or doubled sequence weighs far more.
      expect(Math.max(...exact.map((weight, lost) => Math.abs(weight - (expected.get(lost) ?? 0))))).toBeLessThan(1e-10)
    },
    // The re-rolls shared across weapons take about 3 s each on CI and ran past the default 5 s on a loaded runner.
    // Fewer rolls would drop what they check: a damage re-roll shared across weapons shows only against a second model.
    20_000,
  )
})

describe('a roll changed to an unmodified 6', () => {
  const pair = (unmodifiedSix: 'hit' | 'wound' | undefined, weapon: Partial<CombatInput['weapons'][number]> = {}) => {
    const scenario = input()
    scenario.target.groups[0]!.wounds = 1
    Object.assign(scenario.weapons[0]!, {
      attacks: { dice: 0, sides: 6, bonus: 2 },
      damage: { dice: 0, sides: 6, bonus: 1 },
      unmodifiedSix,
      ...weapon,
    })
    return scenario
  }
  const distribution = (scenario: CombatInput) => calculateCombat(scenario).damage.slice(0, 3)

  it('turns one failed hit roll into a hit', () => {
    // Two hits 8/9 of the time (a lone miss is changed), one hit otherwise; each hit then wounds on a 4+.
    expect(distribution(pair('hit'))).toEqual([expect.closeTo(5 / 18), expect.closeTo(1 / 2), expect.closeTo(2 / 9)])
  })

  it('turns one failed wound roll into a wound', () => {
    // Two 4+ wound rolls: only both failing leaves one unwounded.
    expect(distribution(pair('wound', { torrent: true }))).toEqual([expect.closeTo(0), expect.closeTo(1 / 4), expect.closeTo(3 / 4)])
  })

  it('resolves the same after another attack that began alike and had no such change', () => {
    const plain = { ...pair(undefined).weapons[0]!, skill: 4 }
    const attack = (second: Partial<CombatInput['weapons'][number]>) => ({ ...pair(undefined), weapons: [plain, { ...plain, ...second }] })
    const attacks = [attack({ unmodifiedSix: 'hit' }), attack({}), attack({ unmodifiedSix: 'wound' })]
    for (const order of [attacks, attacks.toReversed()]) {
      const openings = combatOpenings()
      for (const scenario of order)
        expect(calculateCombatSequence([scenario], undefined, [], { openings })).toEqual(calculateCombatSequence([scenario]))
    }
  })

  it('takes a hit roll that a re-roll already failed', () => {
    // Re-rolling failed hits misses each attack 1/9; with two attacks, the change leaves a miss only when both fail.
    expect(calculateCombat(pair('hit', { hitReroll: 'failed', strength: 8 })).meanDamage).toBeCloseTo((2 - 1 / 81) * (5 / 6))
  })

  it('makes the changed hit roll a Critical Hit', () => {
    // Hitting and wounding only on 6s, the changed miss wounds automatically through Lethal Hits whenever either attack misses.
    const scenario = pair('hit', { lethal: true, strength: 1, skill: 6 })
    expect(calculateCombat(scenario).meanDamage).toBeCloseTo(2 / 6 + 35 / 36)
  })

  it('is refused alongside a Command Re-roll', () => {
    const scenario = pair('hit')
    scenario.options.commandReroll = 'wound'
    expect(() => calculateCombat(scenario)).toThrow('not calculated together')
  })

  it('is calculated beside the defender’s single save re-roll', () => {
    const scenario = pair('hit')
    scenario.options.singleRerolls = ['save']
    expect(() => calculateCombat(scenario)).not.toThrow()
  })
})

describe('Command Re-roll', () => {
  /** Two 3+ to-hit, 4+ to-wound attacks of Damage 1 against unsaved one-wound models. */
  const pair = (commandReroll?: CombatInput['options']['commandReroll'], weapon: Partial<CombatInput['weapons'][number]> = {}) => {
    const scenario = input()
    scenario.target.groups[0]!.wounds = 1
    Object.assign(scenario.weapons[0]!, { attacks: { dice: 0, sides: 6, bonus: 2 }, damage: { dice: 0, sides: 6, bonus: 1 }, ...weapon })
    if (commandReroll) scenario.options.commandReroll = commandReroll
    return scenario
  }
  const distribution = (scenario: CombatInput) => calculateCombat(scenario).damage.slice(0, 3)

  it('re-rolls one failed hit roll', () => {
    // Hits: both 4/9 + one miss re-rolled 4/9 × 2/3 = 20/27; one 6/27; none 1/27. Each hit then wounds on a 4+.
    expect(distribution(pair('hit'))).toEqual([expect.closeTo(9 / 27), expect.closeTo(13 / 27), expect.closeTo(5 / 27)])
  })

  it('re-rolls one failed wound roll', () => {
    expect(distribution(pair('wound', { torrent: true }))).toEqual([expect.closeTo(1 / 8), expect.closeTo(3 / 8), expect.closeTo(1 / 2)])
  })

  it('re-rolls one failed save', () => {
    const scenario = pair('save', { torrent: true })
    scenario.target.groups[0]!.save = 4
    expect(distribution(scenario)).toEqual([expect.closeTo(24 / 32), expect.closeTo(7 / 32), expect.closeTo(1 / 32)])
  })

  it('re-rolls the first Attacks roll below its average', () => {
    // Two D6 rolls of 7 on average; when either shows 1–3 (3/4), one becomes a fresh 3.5 instead of 2.
    const scenario = pair('attacks', { torrent: true, strength: 8, count: 2, attacks: { dice: 1, sides: 6, bonus: 0 } })
    scenario.target.groups[0]!.models = 20
    expect(calculateCombat(scenario).meanDamage).toBeCloseTo((7 + (3 / 4) * 1.5) * (5 / 6))
  })

  it('never re-rolls a hit roll another rule already re-rolled', () => {
    expect(distribution(pair('hit', { hitReroll: 'failed' }))).toEqual(distribution(pair(undefined, { hitReroll: 'failed' })))
  })

  it('re-rolls a failed hit roll that re-rolling ones left alone', () => {
    // A 1 is re-rolled by the weapon and stands; a 2 is re-rolled by the Command Re-roll: 4/6 + 2 × 1/6 × 2/3 hit, then 2+ wounds.
    const scenario = pair('hit', { hitReroll: 'ones', strength: 8, attacks: { dice: 0, sides: 6, bonus: 1 } })
    expect(calculateCombat(scenario).meanDamage).toBeCloseTo((8 / 9) * (5 / 6))
  })

  it('cannot re-roll hit rolls for indirect fire', () => {
    const scenario = pair('hit', { indirectFire: true })
    scenario.options.indirectFire = 'spotted'
    const without = structuredClone(scenario)
    delete without.options.commandReroll
    expect(calculateCombat(scenario).damage).toEqual(calculateCombat(without).damage)
  })

  it('is spent once per phase in a sequence', () => {
    const melee = pair('wound', { torrent: true })
    melee.options.phase = 'melee'
    melee.target.groups[0]!.models = 4
    const shooting = structuredClone(melee)
    shooting.options.phase = 'ranged'
    // Each phase alone loses 11/8 wounds on average; together nothing carries over before the four models run out.
    expect(calculateCombatSequence([shooting, melee]).meanDamage).toBeCloseTo(11 / 4)
  })

  it.each([
    ['damage roll', pair('damage'), 'damage roll'],
    ['several-dice Attacks roll', pair('attacks', { attacks: { dice: 2, sides: 6, bonus: 0 } }), 'several dice'],
  ])('refuses a %s', (_, scenario, message) => {
    expect(() => calculateCombat(scenario)).toThrow(message)
  })

  it('refuses a save when the defence groups need different saves', () => {
    const scenario = pair('save')
    scenario.target.groups.push({ models: 1, toughness: 4, save: 3, invulnerable: null, wounds: 3 })
    expect(() => calculateCombat(scenario)).toThrow('save roll is not calculated')
  })

  it('refuses a save when critical wounds need a different save', () => {
    const scenario = pair('save', { criticalAp: -2, criticalWound: 5 })
    scenario.target.groups[0]!.save = 3
    expect(() => calculateCombat(scenario)).toThrow('save roll is not calculated')
  })
})

describe('shooting followed by melee', () => {
  const phase = (kind: 'ranged' | 'melee', damage = 1) => {
    const scenario = input()
    scenario.target.groups = [{ models: 1, toughness: 4, save: 7, invulnerable: null, wounds: 2 }]
    scenario.options.phase = kind
    Object.assign(scenario.weapons[0]!, { torrent: true, damage: { dice: 0, sides: 6, bonus: damage } })
    return scenario
  }

  it('can destroy a target neither phase can destroy alone', () => {
    expect(calculateCombatSequence([phase('ranged'), phase('melee')]).wipe).toBeCloseTo(1 / 4)
  })

  it('counts wounds and models only once when shooting destroys the target', () => {
    const shooting = phase('ranged', 2)
    const melee = phase('melee', 2)
    const result = calculateCombatSequence([shooting, melee])
    expect([result.meanDamage, result.meanKills, result.wipe]).toEqual([expect.closeTo(1.5), expect.closeTo(0.75), expect.closeTo(0.75)])
  })

  it('keeps damage from spilling between models across phases', () => {
    const shooting = phase('ranged', 3)
    shooting.target.groups[0]!.models = 2
    const melee = structuredClone(shooting)
    melee.options.phase = 'melee'
    expect(calculateCombatSequence([shooting, melee]).wipe).toBeCloseTo(1 / 4)
  })

  it('preserves existing wounds and applies each phase’s defences', () => {
    const shooting = phase('ranged')
    shooting.target.groups[0]!.wounds = 3
    shooting.target.damage = 1
    const melee = structuredClone(shooting)
    melee.options.phase = 'melee'
    melee.target.feelNoPain = 4
    expect(calculateCombatSequence([shooting, melee]).wipe).toBeCloseTo(1 / 8)
  })

  it('uses the surviving allocation group’s defences for melee', () => {
    const shooting = phase('ranged')
    shooting.target.groups = [
      { models: 1, toughness: 8, save: 7, invulnerable: null, wounds: 1 },
      { models: 1, toughness: 4, save: 7, invulnerable: null, wounds: 1 },
    ]
    const melee = structuredClone(shooting)
    melee.options.phase = 'melee'
    expect(calculateCombatSequence([shooting, melee]).wipe).toBeCloseTo(1 / 12)
  })

  it('wounds against the Toughness a leader keeps once its bodyguards are destroyed', () => {
    const shooting = phase('ranged')
    shooting.weapons[0]!.strength = 16
    shooting.target.groups = [
      { unit: 'guard', models: 1, toughness: 8, save: 7, invulnerable: null, wounds: 1 },
      { unit: 'leader', models: 1, toughness: 8, save: 7, invulnerable: null, wounds: 3 },
    ]
    const melee = structuredClone(shooting)
    melee.options.phase = 'melee'
    melee.weapons[0]!.strength = 4
    const unprotected = structuredClone(melee)
    unprotected.target.groups[1]!.toughness = 4
    // Shooting destroys the guard on a 2+; melee then wounds the T4 leader on a 4+, or the T8 guard on a 6+.
    expect(
      calculateCombatSequence([shooting, melee], undefined, [undefined, [{ units: ['guard'], input: unprotected }]]).meanDamage,
    ).toBeCloseTo(5 / 6 + (5 / 6) * (1 / 2) + (1 / 6) * (1 / 6))
  })

  it('counts Cleave from the models surviving at the start of melee', () => {
    const shooting = phase('ranged')
    shooting.target.groups[0]!.models = 5
    shooting.target.groups[0]!.wounds = 1
    const melee = structuredClone(shooting)
    melee.options.phase = 'melee'
    melee.weapons[0]!.cleave = 1
    expect(calculateCombatSequence([shooting, melee]).meanKills).toBeCloseTo(1.25)
  })

  it('includes mortal wounds before and after phase attacks', () => {
    const shooting = phase('ranged')
    shooting.weapons = []
    shooting.mortalWounds = [{ timing: 'after', rolls: 1, outcomes: [{ min: 1, max: 6, damage: { dice: 0, sides: 6, bonus: 1 } }] }]
    expect(calculateCombatSequence([shooting, phase('melee')]).wipe).toBeCloseTo(1 / 2)
  })

  it('refuses mismatched target health between phases', () => {
    const melee = phase('melee')
    melee.target.groups[0]!.wounds = 3
    expect(() => calculateCombatSequence([phase('ranged'), melee])).toThrow('same target')
  })
})

describe('uncapped kills', () => {
  const nightbringer = (models: number) => {
    const target = { groups: [{ models, toughness: 6, save: 3, invulnerable: null, wounds: 3 }], feelNoPain: null }
    const shooting = input()
    shooting.target = target
    Object.assign(shooting.weapons[0]!, { attacks: { dice: 1, sides: 3, bonus: 0 }, skill: 2, strength: 12, ap: -3 })
    const melee = input()
    melee.target = target
    melee.options.phase = 'melee'
    Object.assign(melee.weapons[0]!, { attacks: { dice: 0, sides: 6, bonus: 6 }, skill: 2, strength: 14, ap: -4 })
    return [shooting, melee]
  }

  it('averages every model the attacks would destroy, beyond the size of the target', () => {
    expect(calculateCombatSequence(nightbringer(3)).uncappedKills).toBeCloseTo(2 * (5 / 6) ** 3 + 6 * (5 / 6) ** 2)
  })

  it('does not change with the size of the target', () => {
    expect(calculateCombatSequence(nightbringer(4)).uncappedKills).toBeCloseTo(calculateCombatSequence(nightbringer(3)).uncappedKills!)
  })

  it('equals the models lost when the attacks cannot destroy the target', () => {
    const result = calculateCombat(input())
    expect(result.uncappedKills).toBe(result.meanKills)
  })

  it('averages damage past the total wounds, losing only what overkills each model', () => {
    const scenario = input()
    scenario.target.groups[0]!.models = 1
    scenario.weapons[0]!.attacks.bonus = 20
    expect(calculateCombat(scenario).uncappedDamage).toBeCloseTo(20 * (2 / 3) * (1 / 2) * 2)
  })

  it('equals the wounds lost when the attacks cannot destroy the target', () => {
    const result = calculateCombat(input())
    expect(result.uncappedDamage).toBe(result.meanDamage)
  })

  it('counts Blast attacks against the real target size', () => {
    const scenario = input()
    scenario.target.groups[0]!.wounds = 1
    Object.assign(scenario.weapons[0]!, { count: 5, blast: 1, torrent: true, strength: 8, damage: { dice: 0, sides: 6, bonus: 1 } })
    expect(calculateCombat(scenario).uncappedKills).toBeCloseTo(10 * (5 / 6))
  })

  it('is omitted for a target with more than one defence profile', () => {
    const scenario = input()
    scenario.target.groups.push({ models: 1, toughness: 4, save: 3, invulnerable: null, wounds: 4 })
    expect(calculateCombat(scenario).uncappedKills).toBeUndefined()
  })

  const horde = (weapon: Partial<CombatInput['weapons'][number]>) => {
    const scenario = input()
    scenario.target.groups[0]!.wounds = 1
    Object.assign(scenario.weapons[0]!, { count: 2, attacks: { dice: 0, sides: 6, bonus: 60 }, strength: 8, ...weapon })
    return scenario
  }

  it('is omitted when the model limit could hide kills', () => {
    expect(calculateCombat(horde({ torrent: true })).uncappedKills).toBeUndefined()
  })

  it('remains when the attacks cannot plausibly reach the model limit', () => {
    expect(calculateCombat(horde({ skill: 6 })).uncappedKills).toBeCloseTo(120 * (1 / 6) * (5 / 6))
  })
})

it('takes as many single re-rolls as a unit’s rules stack, as five from two rules', () => {
  const scenario = input()
  scenario.options.singleRerolls = ['hit', 'hit', 'wound', 'wound', 'damage']
  expect(combatSchema.safeParse(scenario).success).toBe(true)
})

describe('what each weapon’s attacks come to', () => {
  const breakdown = (scenario: CombatInput) => calculateCombat(scenario, undefined, { breakdown: true }).breakdown!
  const steps = (weapon: CombatInput['weapons'][number], more: Partial<typeof weapon>) => ({ ...weapon, ...more })

  it('is the mean of each step, with the extra hits and wounds its abilities give', () => {
    // Of six 3+ attacks, three hit, one is a critical that hits twice and wounds once by Lethal Hits. The four other hits
    // wound on a 4+, and a third of those wounds are Devastating; a 3+ save stops two thirds of the rest.
    const scenario = input()
    Object.assign(scenario.target.groups[0]!, { models: 20, save: 3 })
    Object.assign(scenario.weapons[0]!, {
      count: 6,
      sustained: 1,
      lethal: true,
      devastating: true,
      damage: { dice: 0, sides: 6, bonus: 1 },
    })
    const [weapon] = breakdown(scenario).weapons
    expect(weapon!.attacks).toBeCloseTo(6, 9)
    expect(weapon!.hits).toBeCloseTo(5, 9)
    expect(weapon!.wounds).toBeCloseTo(1 + 4 / 2, 9)
    expect(weapon!.unsaved).toBeCloseTo(4 / 6 + (1 + 4 / 3) / 3, 9)
    expect(weapon!.damage).toBeCloseTo(weapon!.unsaved, 9)
  })

  it('counts a later weapon only while the target stands, and no damage past its last wound', () => {
    // Two automatic hits wound a lone one-wound model on a 2+: it survives both 1 time in 36.
    const scenario = input()
    Object.assign(scenario.target.groups[0]!, { models: 1, wounds: 1 })
    const gun = steps(scenario.weapons[0]!, { count: 2, strength: 8, torrent: true })
    scenario.weapons = [gun, gun]
    const [first, second] = breakdown(scenario).weapons
    expect(first!.unsaved).toBeCloseTo(5 / 3, 9)
    expect(first!.damage).toBeCloseTo(35 / 36, 9)
    expect(second!.attacks).toBeCloseTo(2 / 36, 9)
    expect(second!.damage).toBeCloseTo(35 / 36 ** 2, 9)
  })

  it('adds up to the headline with mixed saves, a re-roll and mortal wounds, and names each weapon by its place', () => {
    const scenario = input()
    const [gun] = scenario.weapons
    scenario.target.groups = [
      { models: 2, toughness: 4, save: 3, invulnerable: null, wounds: 2 },
      { models: 1, toughness: 5, save: 2, invulnerable: 4, wounds: 4 },
    ]
    scenario.weapons = [
      steps(gun!, { count: 9, range: 12 }),
      steps(gun!, { count: 10, ap: -1, damage: { dice: 0, sides: 6, bonus: 1 } }),
      steps(gun!, { count: 3, strength: 8, ap: -3, devastating: true, damage: { dice: 1, sides: 6, bonus: 0 } }),
    ]
    Object.assign(scenario.options, { distance: 18, commandReroll: 'wound' })
    scenario.mortalWounds = [{ timing: 'after', rolls: 2, outcomes: [{ min: 4, max: 6, damage: { dice: 1, sides: 3, bonus: 0 } }] }]
    const result = calculateCombat(scenario, undefined, { breakdown: true })
    const { weapons, mortalWounds } = result.breakdown!
    expect(weapons.map(({ weapon }) => weapon)).toEqual([1, 2])
    expect(mortalWounds).toBeGreaterThan(0)
    expect(weapons.reduce((total, { damage }) => total + damage, mortalWounds)).toBeCloseTo(result.meanDamage, 9)
    expect(result.damage).toEqual(calculateCombat(scenario).damage)
  })
})

describe('Snap Shooting', () => {
  /** Mean hits of twelve attacks by a weapon, before the target can fall. */
  const hits = (weapon: Partial<CombatInput['weapons'][number]>, options: Partial<CombatInput['options']>) => {
    const scenario = input()
    Object.assign(scenario.weapons[0]!, { attacks: { dice: 0, sides: 6, bonus: 12 }, ...weapon })
    Object.assign(scenario.options, options)
    return calculateCombat(scenario, undefined, { breakdown: true }).breakdown!.weapons[0]?.hits
  }

  it('hits on an unmodified 6 alone, whatever the BS, modifiers and re-rolls', () => {
    const helped = { hitModifier: 1, hitReroll: 'failed', commandReroll: 'hit', plungingFire: true } as const
    expect(hits({ skill: 2 }, { snapShooting: 6, ...helped })).toBeCloseTo(2, 9)
    expect(hits({ skill: 6 }, { snapShooting: 6, cover: true, hitModifier: -1 })).toBeCloseTo(2, 9)
  })

  it('hits on the better roll a rule gives it', () => {
    expect(hits({ skill: 6 }, { snapShooting: 5 })).toBeCloseTo(4, 9)
    expect(hits({ skill: 6 }, { snapShooting: 2 })).toBeCloseTo(10, 9)
  })

  it('scores no Critical Hits, so Sustained Hits and Lethal Hits do nothing', () => {
    expect(hits({ sustained: 2, criticalHit: 4 }, { snapShooting: 6 })).toBeCloseTo(2, 9)
    const wounds = (lethal: boolean) => {
      const scenario = input()
      Object.assign(scenario.weapons[0]!, { lethal, strength: 2 })
      Object.assign(scenario.options, { snapShooting: 6 })
      return calculateCombat(scenario).meanDamage
    }
    expect(wounds(true)).toBe(wounds(false))
  })

  it('leaves Torrent hitting without a roll', () => expect(hits({ torrent: true }, { snapShooting: 6 })).toBeCloseTo(12, 9))

  it('reaches no target past 24 inches, however far the weapon does', () => {
    expect(hits({ range: 48 }, { snapShooting: 6, distance: 24 })).toBeCloseTo(2, 9)
    expect(hits({ range: 48 }, { snapShooting: 6, distance: 25 })).toBeUndefined()
    expect(hits({ range: 48 }, { distance: 25 })).toBeCloseTo(8, 9)
  })
})

// A Character leading a unit falls last, so the Feel No Pain it shares holds for every model still standing.
describe('mortal wounds that come with attacks on a unit sharing a Feel No Pain', () => {
  const outcomes = [{ min: 1, max: 6, damage: { dice: 0, sides: 6 as const, bonus: 3 } }]
  const struck = (order: ['Squad', 'Leader'] | ['Leader', 'Squad'], ability: object = { withAttacks: true }) => {
    const scenario = input()
    const group = { models: 2, toughness: 4, save: 7, invulnerable: null, wounds: 2 }
    const shared = { ...group, unit: 'Squad', feelNoPainSources: [{ unit: 'Leader', value: 5 }] }
    scenario.target.groups = order.map((unit) => (unit === 'Squad' ? shared : { ...group, unit }))
    return calculateCombat({ ...scenario, weapons: [], mortalWounds: [{ timing: 'after', rolls: 1, outcomes, ...ability }] })
  }
  it('rolls it against each while its source falls last', () => expect(struck(['Squad', 'Leader']).meanDamage).toBeCloseTo(2, 9))
  it('refuses where the source can fall first, and any that come apart from attacks', () => {
    expect(() => struck(['Leader', 'Squad'])).toThrow('Shared Feel No Pain')
    expect(() => struck(['Squad', 'Leader'], {})).toThrow('Shared Feel No Pain')
  })
})
