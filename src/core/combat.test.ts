import { describe, expect, it } from 'vitest'
import {
  calculateCombat,
  calculateCombatSequence,
  combatOpenings,
  combatSchema,
  diceExpression,
  reachesTarget,
  woundTarget,
  DEFAULT_COMBAT_OPTIONS,
  type CombatInput,
  type CombatOptions,
  type CombatTargetGroup,
  type CombatWeapon,
} from './combat'
import { D3, D6, flat, weaponFixture } from './combat.fixtures'
import { attackSequence, sampleCombat } from './combatReference.fixtures'

type ZeroDamage = NonNullable<CombatTargetGroup['zeroDamage']>[number]
type Change = {
  weapon?: Partial<CombatWeapon>
  group?: Partial<CombatTargetGroup>
  target?: Partial<CombatInput['target']>
  options?: Partial<CombatOptions>
} & Partial<Pick<CombatInput, 'weapons' | 'mortalWounds'>>

/** One three-damage attack at five two-wound models without a save, with these changes. */
const input = ({ weapon, group, target, options, ...change }: Change = {}): CombatInput => ({
  target: { groups: [{ models: 5, toughness: 4, save: 7, invulnerable: null, wounds: 2, ...group }], feelNoPain: null, ...target },
  weapons: [gun(weapon)],
  options: { ...DEFAULT_COMBAT_OPTIONS, ...options },
  ...change,
})
const gun = (overrides: Partial<CombatWeapon> = {}) => weaponFixture({ damage: flat(3), ...overrides })
const oneModel = (overrides: Partial<CombatTargetGroup> = {}): CombatTargetGroup => ({
  models: 1,
  toughness: 4,
  save: 7,
  invulnerable: null,
  wounds: 1,
  ...overrides,
})

function rolls(...values: number[]) {
  let at = 0
  return () => {
    const value = values[at++]
    if (value === undefined) throw new Error('Unexpected dice roll')
    return (value - 0.5) / 6
  }
}

const rolled = (change: Change, dice: number[]) => attackSequence(input(change), rolls(...dice))

describe('combat', () => {
  describe('indirect shooting', () => {
    const damage = (options: Partial<CombatOptions>, weapon: Partial<CombatWeapon>, dice: number[]) =>
      rolled({ weapon: { indirectFire: true, damage: flat(1), ...weapon }, options }, dice).damage
    it.each([
      ['unobserved', [0, 0, 0, 0, 0, 1]],
      ['spotted', [0, 0, 0, 1, 1, 1]],
    ] as const)('enforces the unmodified hit floor for %s fire before critical hits and modifiers', (indirectFire, damages) => {
      expect([1, 2, 3, 4, 5, 6].map((hit) => damage({ indirectFire, hitModifier: 1 }, { skill: 2, criticalHit: 2 }, [hit, 6, 1]))).toEqual(
        damages,
      )
    })
    it.each<[string, Partial<CombatOptions>, Partial<CombatWeapon>]>([
      ['options', { hitReroll: 'failed' }, {}],
      ['weapon', {}, { hitReroll: 'failed' }],
    ])('disables hit rerolls granted by %s', (_, options, weapon) => {
      expect(damage({ indirectFire: 'spotted', ...options }, weapon, [1])).toBe(0)
    })
    it('applies cover as well as the minimum unmodified hit roll', () => {
      expect(damage({ indirectFire: 'spotted' }, { skill: 4 }, [4])).toBe(0)
    })
    it.each(['ignoresCover', 'psychic'])('honours %s when resolving indirect cover', (ability) => {
      expect(damage({ indirectFire: 'spotted' }, { skill: 4, [ability]: true }, [4, 6, 1])).toBe(1)
    })
    it('does not let psychic attacks ignore the unmodified hit floor', () => {
      expect(damage({ indirectFire: 'unobserved' }, { psychic: true, criticalHit: 4, ignoreHitModifiers: true }, [5])).toBe(0)
    })
    it('keeps ordinary weapons direct and allows their hit rerolls', () => {
      expect(damage({ indirectFire: 'unobserved', hitReroll: 'failed' }, { indirectFire: false }, [1, 3, 6, 1])).toBe(1)
    })
    it('allows an indirect-capable weapon to fire directly', () => {
      expect(damage({ indirectFire: 'direct' }, {}, [3, 6, 1])).toBe(1)
    })
    it('does not apply shooting restrictions to melee', () => {
      expect(damage({ phase: 'melee', indirectFire: 'unobserved' }, {}, [3, 6, 1])).toBe(1)
    })
  })

  it('rolls Sustained Hits separately for every critical hit without making extra hits lethal', () => {
    expect(
      rolled(
        { group: { models: 10, wounds: 1 }, weapon: { attacks: flat(2), lethal: true, sustained: D3, damage: flat(1) } },
        [6, 1, 4, 6, 6, 1, 4, 4, 1, 1, 1, 1, 1],
      ),
    ).toEqual({ damage: 5, killed: 5 })
  })
  it('does not roll variable Sustained Hits on a normal hit', () => {
    expect(rolled({ weapon: { sustained: D3 } }, [3, 4, 1]).damage).toBe(2)
  })
  it.each([
    [false, [4, 1], 1],
    [true, [1, 4, 4, 1, 1], 2],
  ])('rolls Rapid Fire per weapon only at half range (%s)', (halfRange, dice, killed) => {
    expect(rolled({ weapon: { rapidFire: D3, torrent: true }, options: { halfRange } }, dice).killed).toBe(killed)
  })
  describe('distance to the target', () => {
    const rapidFire = (options: Partial<CombatOptions>) =>
      calculateCombat(input({ weapon: { range: 24, rapidFire: D3, torrent: true }, options })).meanDamage
    it('leaves out a weapon that cannot reach the target', () => expect(rapidFire({ distance: 25 })).toBe(0))
    it('leaves out every weapon farther away than the target can be targeted from', () => {
      expect(rapidFire({ distance: 19, targetableWithin: 18 })).toBe(0)
      expect(rapidFire({ distance: 18, targetableWithin: 18 })).toBe(rapidFire({ distance: 18 }))
      expect(rapidFire({ targetableWithin: 18 })).toBe(rapidFire({}))
    })
    it('leaves the target alone past the range of the attacks its mortal wounds come with, but not of ones apart', () => {
      const outcomes = [{ min: 1, max: 6, damage: flat(1) }]
      const reached = (ability: object) =>
        reachesTarget({
          ...input({ weapon: { range: 24 }, options: { distance: 30 } }),
          mortalWounds: [{ timing: 'after', rolls: 1, outcomes, ...ability }],
        })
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
    expect(
      calculateCombat(
        input({ weapons: [], mortalWounds: [{ timing: 'before', rolls: 3, limit: 1, outcomes: [{ min: 2, max: 6, damage: flat(1) }] }] }),
      ).meanDamage,
    ).toBeCloseTo(1 - 1 / 6 ** 3, 12)
  })
  it('keeps the odds whole when the rolls cannot reach the mortal wound cap', () => {
    expect(
      calculateCombat(
        input({ weapons: [], mortalWounds: [{ timing: 'before', rolls: 1, limit: 6, outcomes: [{ min: 3, max: 6, damage: flat(1) }] }] }),
      ).meanDamage,
    ).toBeCloseTo(4 / 6, 12)
  })
  it('counts Cleave attacks from the original target size throughout the attack sequence', () => {
    expect(
      rolled({ group: { models: 5, wounds: 1 }, weapon: { count: 2, cleave: 1, torrent: true } }, [4, 4, 4, 4, 1, 1, 1, 1]).killed,
    ).toBe(4)
  })
  it('bounds work using maximum variable extra hits', () => {
    expect(() =>
      calculateCombat(input({ weapon: { count: 100, attacks: flat(10), sustained: { dice: 10, sides: 6, bonus: 100 } } })),
    ).toThrow('too large')
  })
  it('rerolls a damage roll of one once before applying prevention', () => {
    expect(
      rolled({ group: { wounds: 8 }, target: { damageReduction: 1 }, weapon: { damage: D6, damageReroll: 'ones' } }, [3, 4, 1, 1, 4]),
    ).toEqual({ damage: 3, killed: 0 })
  })
  it('keeps a second damage roll of one', () => {
    expect(rolled({ weapon: { damage: D6, damageReroll: 'ones' } }, [3, 4, 1, 1, 1])).toEqual({ damage: 1, killed: 0 })
  })
  const freeDamageReroll = () => input({ group: { wounds: 3 }, weapon: { damage: D6, damageReroll: 'any' } })
  it('keeps a free damage roll that destroys the model', () =>
    expect(attackSequence(freeDamageReroll(), rolls(3, 4, 1, 3))).toEqual({ damage: 3, killed: 1 }))
  it('re-rolls a free damage roll below what a fresh roll takes off the model', () =>
    expect(attackSequence(freeDamageReroll(), rolls(3, 4, 1, 2, 5))).toEqual({ damage: 3, killed: 1 }))
  it('spills separate mortal wounds across models before ordinary attacks', () => {
    expect(
      rolled({ mortalWounds: [{ timing: 'before', rolls: 1, outcomes: [{ min: 2, max: 6, damage: flat(3) }] }] }, [2, 3, 4, 1]),
    ).toEqual({ damage: 4, killed: 2 })
  })
  it('resolves after-attack mortal wounds after discarding normal overkill', () => {
    expect(
      rolled({ mortalWounds: [{ timing: 'after', rolls: 1, outcomes: [{ min: 2, max: 6, damage: flat(3) }] }] }, [3, 4, 1, 2]),
    ).toEqual({
      damage: 5,
      killed: 2,
    })
  })
  it('does not apply saves or damage reduction to separate mortal wounds', () => {
    expect(
      rolled(
        {
          group: { invulnerable: 2 },
          target: { damageReduction: 2, damageDivisor: 2 },
          weapons: [],
          mortalWounds: [{ timing: 'before', rolls: 1, outcomes: [{ min: 2, max: 6, damage: flat(3) }] }],
        },
        [2],
      ),
    ).toEqual({ damage: 3, killed: 1 })
  })
  it('uses mortal-only FNP on separate mortal wounds', () => {
    expect(
      rolled(
        {
          target: { mortalFeelNoPain: 4 },
          weapons: [],
          mortalWounds: [{ timing: 'before', rolls: 1, outcomes: [{ min: 2, max: 6, damage: flat(3) }] }],
        },
        [2, 3, 4, 5],
      ),
    ).toEqual({ damage: 1, killed: 0 })
  })
  it('keeps mortal-only FNP out of normal weapon damage', () => {
    expect(rolled({ target: { mortalFeelNoPain: 2 } }, [3, 4, 1])).toEqual({ damage: 2, killed: 1 })
  })
  it('uses mortal-only FNP on devastating wounds without spilling over', () => {
    expect(rolled({ target: { mortalFeelNoPain: 4 }, weapon: { devastating: true } }, [3, 6, 3, 3, 3])).toEqual({ damage: 2, killed: 1 })
  })
  it('matches the independent mean for an activated 2+ D3 mortal ability', () => {
    expect(
      calculateCombat(input({ weapons: [], mortalWounds: [{ timing: 'before', rolls: 1, outcomes: [{ min: 2, max: 6, damage: D3 }] }] }))
        .meanDamage,
    ).toBeCloseTo(5 / 3, 12)
  })
  it('rejects overlapping mortal-wound outcomes', () => {
    expect(() =>
      calculateCombat(
        input({
          mortalWounds: [
            {
              timing: 'before',
              rolls: 1,
              outcomes: [
                { min: 2, max: 5, damage: flat(1) },
                { min: 5, max: 6, damage: flat(2) },
              ],
            },
          ],
        }),
      ),
    ).toThrow()
  })
  it('stops counting separate mortal wounds once the target is destroyed', () => {
    expect(
      calculateCombat(
        input({
          target: { feelNoPain: 5 },
          mortalWounds: [{ timing: 'before', rolls: 100, outcomes: [{ min: 1, max: 6, damage: { dice: 10, sides: 6, bonus: 100 } }] }],
        }),
      ).wipe,
    ).toBeCloseTo(1, 10)
  })
  it('psychic attacks ignore a worsened ballistic skill', () => {
    expect(rolled({ weapon: { psychic: true, skill: 4, baseSkill: 3 } }, [3, 4, 1]).damage).toBe(2)
  })
  it('psychic melee attacks still use their modified weapon skill', () => {
    expect(rolled({ weapon: { psychic: true, skill: 4, baseSkill: 3 }, options: { phase: 'melee' } }, [3]).damage).toBe(0)
  })
  it('preserves automatic Anti wounds alongside a lower successful critical threshold', () => {
    expect(
      rolled(
        { group: { invulnerable: 2 }, weapon: { strength: 1, criticalWound: 5, successfulCriticalWound: 4, devastating: true } },
        [3, 5],
      ).damage,
    ).toBe(2)
  })
  it('ignores negative hit modifiers while retaining a separate positive modifier', () => {
    expect(rolled({ weapon: { ignoreHitModifiers: true }, options: { hitModifier: 0, psychicHitModifier: 1 } }, [2, 4, 1]).damage).toBe(2)
  })
  it('ignores negative wound modifiers while retaining a separate positive modifier', () => {
    expect(
      rolled({ weapon: { ignoreWoundModifiers: true }, options: { woundModifier: 0, positiveWoundModifier: 1 } }, [3, 3, 1]).damage,
    ).toBe(2)
  })
  it('ignores worsening skill and cover together', () => {
    expect(rolled({ weapon: { skill: 5, baseSkill: 3, ignoreSkillModifiers: true }, options: { cover: true } }, [3, 4, 1]).damage).toBe(2)
  })
  it('does not worsen an improved skill when ignoring modifiers', () => {
    expect(rolled({ weapon: { skill: 2, baseSkill: 3, ignoreSkillModifiers: true } }, [2, 4, 1]).damage).toBe(2)
  })
  it('does not turn a failed five into a successful-only critical hit', () => {
    expect(rolled({ weapon: { skill: 6, successfulCriticalHit: 5, lethal: true } }, [5]).damage).toBe(0)
  })
  it('an unconditional critical threshold makes a five hit automatically', () => {
    expect(rolled({ weapon: { skill: 6, criticalHit: 5, lethal: true } }, [5, 2]).killed).toBe(1)
  })
  it('rerolls failed fives before assigning successful-only critical hits', () => {
    expect(rolled({ weapon: { skill: 6, successfulCriticalHit: 5, lethal: true, hitReroll: 'failed' } }, [5, 6, 2]).killed).toBe(1)
  })
  it('does not turn a failed five into a successful-only critical wound', () => {
    expect(rolled({ weapon: { strength: 1, criticalWound: 6, successfulCriticalWound: 5, devastating: true } }, [3, 5]).damage).toBe(0)
  })
  it('keeps automatic lethal wounds from becoming critical wounds', () => {
    expect(
      rolled({ group: { save: 2 }, weapon: { lethal: true, criticalWound: 6, successfulCriticalWound: 5, devastating: true } }, [6, 2])
        .damage,
    ).toBe(0)
  })
  it('all successful hits being critical does not apply to Torrent', () => {
    expect(rolled({ weapon: { torrent: true, allHitsCritical: true, lethal: true } }, [1]).damage).toBe(0)
  })
  it('halves damage before reduction and rounds up before prevention', () => {
    expect(
      rolled(
        { group: { wounds: 10 }, target: { damageDivisor: 2, damageReduction: 1, feelNoPain: 5 }, weapon: { damage: flat(7) } },
        [3, 4, 2, 5, 4, 4],
      ).damage,
    ).toBe(2)
  })
  it.each([
    [4, 1],
    [5, 0],
  ])('strength %i applies the stronger-attack penalty only when needed', (strength, damage) => {
    expect(
      rolled({ weapon: { strength, strongerWoundModifier: -1, damage: flat(1) } }, [3, strength === 4 ? 4 : 3, ...(damage ? [1] : [])])
        .damage,
    ).toBe(damage)
  })
  it.each([
    [3, 4, 1],
    [4, 3, 1],
    [5, 2, 0],
  ])('applies a not-stronger wound bonus for Strength %i', (strength, wound, damage) => {
    expect(rolled({ weapon: { strength, notStrongerWoundModifier: 1, damage: flat(1) } }, [3, wound, ...(damage ? [1] : [])]).damage).toBe(
      damage,
    )
  })
  it.each([
    [4, 0],
    [6, 2],
  ])('a wound roll of %i applies critical AP only to a critical wound', (wound, damage) => {
    expect(rolled({ group: { save: 3 }, weapon: { criticalAp: -1 } }, [3, wound, 3]).damage).toBe(damage)
  })
  it('combines scoped and global hit modifiers before capping', () => {
    expect(rolled({ weapon: { hitModifier: -1 }, options: { hitModifier: 2 } }, [2, 4, 1]).killed).toBe(1)
  })
  it('starts damage allocation on the already wounded model without spilling', () => {
    expect(rolled({ target: { damage: 1 }, weapon: { attacks: flat(2) } }, [3, 4, 3, 4, 2, 2])).toEqual({ damage: 3, killed: 2 })
  })
  it('bounds the damage distribution by remaining wounds', () => {
    expect(calculateCombat(input({ group: { models: 1 }, target: { damage: 1 } })).damage).toHaveLength(2)
  })
  it('rejects a front model with no wounds remaining', () => {
    expect(() => calculateCombat(input({ target: { damage: 2 } }))).toThrow('at least one wound')
  })
  it('reduces each damage packet before damage prevention', () => {
    expect(rolled({ target: { damageReduction: 2, feelNoPain: 5 } }, [3, 4, 2, 4])).toEqual({ damage: 1, killed: 0 })
  })
  it('damage reduction cannot reduce a positive packet below one', () => {
    expect(rolled({ target: { damageReduction: 5 } }, [3, 4, 2])).toEqual({ damage: 1, killed: 0 })
  })
  it('damage reduction does not turn zero damage into a wound', () => {
    expect(rolled({ target: { damageReduction: 1 }, weapon: { damage: flat(0) } }, [3, 4, 2])).toEqual({ damage: 0, killed: 0 })
  })
  it.each([
    ['2D6+3', { dice: 2, sides: 6, bonus: 3 }],
    ['D3', D3],
    ['4', flat(4)],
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
    expect(rolled({}, [3, 4, 2])).toEqual({ damage: 2, killed: 1 })
  })
  it('allocates the next attack to the already wounded model', () => {
    expect(rolled({ weapon: { attacks: flat(3), damage: flat(1) } }, [3, 4, 3, 4, 3, 4, 2, 2, 2])).toEqual({ damage: 3, killed: 1 })
  })
  it('uses an invulnerable save when AP defeats armour', () => {
    expect(rolled({ group: { invulnerable: 4 }, weapon: { ap: -4 } }, [3, 4, 4]).damage).toBe(0)
  })
  it('cover worsens ballistic skill rather than improving armour', () => {
    expect(rolled({ options: { cover: true } }, [3]).damage).toBe(0)
  })
  it('cover does not affect melee attacks', () => {
    expect(rolled({ options: { cover: true, phase: 'melee' } }, [3, 4, 2]).killed).toBe(1)
  })
  it('ignores cover for a weapon that says so', () => {
    expect(rolled({ weapon: { ignoresCover: true }, options: { cover: true } }, [3, 4, 2]).killed).toBe(1)
  })
  it('keeps the cover of a Stealth target against a weapon that ignores cover', () => {
    const meanDamage = (options: { stealth?: boolean }, ignoresCover: boolean) =>
      calculateCombat(input({ weapon: { ignoresCover }, options: { cover: true, ...options } })).meanDamage
    expect(meanDamage({ stealth: true }, true)).toBe(meanDamage({}, false))
    expect(meanDamage({}, true)).toBeGreaterThan(meanDamage({ stealth: true }, true))
  })
  it('a torrent hit cannot trigger lethal or sustained hits', () => {
    expect(rolled({ weapon: { torrent: true, lethal: true, sustained: 2 } }, [1]).damage).toBe(0)
  })
  it("sizes a torrent weapon's work without the sustained hits it cannot score", () => {
    // Six D6 flamers against a leader whose invulnerable save splits the target's saves: with Sustained Hits 2 counted,
    // the estimate went past the MCP tools' cap although the distribution is the one without it.
    const flamers = (sustained: number) =>
      input({
        target: {
          groups: [
            { models: 1, toughness: 4, save: 3, invulnerable: 4, wounds: 5 },
            { models: 9, toughness: 4, save: 3, invulnerable: null, wounds: 2 },
          ],
        },
        weapon: { count: 6, attacks: D6, damage: flat(1), torrent: true, lethal: true, sustained },
      })
    expect(calculateCombat(flamers(2), 5_000_000)).toEqual(calculateCombat(flamers(0), 5_000_000))
  })
  it('extends a target for uncapped means only as far as a torrent weapon can reach without sustained hits', () => {
    // Six D6 Torrent attacks reach at most 36 models; counting Sustained Hits 2 would extend the target to 100, whose
    // work passes this budget, so the uncapped means were dropped although they match the ones without Sustained Hits.
    const flamers = (sustained: number) =>
      input({
        target: { groups: [{ models: 10, toughness: 4, save: 3, invulnerable: null, wounds: 2 }] },
        weapon: { count: 6, attacks: D6, strength: 5, ap: -1, damage: flat(1), torrent: true, devastating: true, sustained },
      })
    const result = calculateCombat(flamers(2), 600_000)
    expect(result.uncappedKills).toBeDefined()
    expect(result).toEqual(calculateCombat(flamers(0), 600_000))
  })
  it('extra sustained hits still roll to wound when the original hit is lethal', () => {
    expect(rolled({ weapon: { lethal: true, sustained: 1 } }, [6, 2, 1]).killed).toBe(1)
  })
  it('anti critical wounds bypass saves through devastating wounds', () => {
    expect(rolled({ group: { invulnerable: 2 }, weapon: { devastating: true, criticalWound: 4 } }, [3, 4]).killed).toBe(1)
  })
  it('a lethal hit is not a critical wound', () => {
    expect(rolled({ group: { invulnerable: 2 }, weapon: { devastating: true, lethal: true } }, [6, 2]).damage).toBe(0)
  })
  it('can decline lethal hits to attempt a critical wound', () => {
    expect(rolled({ weapon: { devastating: true, lethal: true }, options: { lethal: false } }, [6, 6]).killed).toBe(1)
  })
  it('re-rolls a failed wound once for twin-linked', () => {
    expect(rolled({ weapon: { twinLinked: true } }, [3, 1, 4, 2]).killed).toBe(1)
  })
  it('an unmodified one still misses with a positive modifier', () => {
    expect(rolled({ options: { hitModifier: 1 } }, [1]).damage).toBe(0)
  })
  it('an unmodified six still hits with a negative modifier', () => {
    expect(rolled({ weapon: { skill: 6 }, options: { hitModifier: -1 } }, [6, 4, 2]).killed).toBe(1)
  })
  it('caps the combined heavy and hit roll bonus at plus one', () => {
    expect(rolled({ weapon: { skill: 4, heavy: true }, options: { hitModifier: 1, heavy: true } }, [2]).damage).toBe(0)
  })
  it('caps stacked penalties only after including a weapon’s Heavy bonus', () => {
    expect(rolled({ weapon: { heavy: true }, options: { hitModifier: -2, heavy: true } }, [3]).damage).toBe(0)
  })
  it('keeps beneficial Psychic modifiers when ignoring a separate penalty', () => {
    expect(rolled({ weapon: { psychic: true }, options: { hitModifier: 0, psychicHitModifier: 1 } }, [2, 4, 2]).killed).toBe(1)
  })
  it('applies cover separately from the hit modifier', () => {
    expect(rolled({ options: { cover: true, hitModifier: -1 } }, [4]).damage).toBe(0)
  })
  it('psychic ignores detrimental modifiers while keeping heavy', () => {
    expect(
      rolled({ weapon: { psychic: true, heavy: true }, options: { cover: true, hitModifier: -1, heavy: true } }, [2, 4, 2]).killed,
    ).toBe(1)
  })
  it('blast counts the target models before any weapons attack', () => {
    expect(rolled({ weapon: { count: 2, blast: 1 } }, [3, 4, 3, 4, 3, 4, 3, 4, 2, 2, 2, 2]).killed).toBe(4)
  })
  it('melta adds damage at half range', () => {
    expect(rolled({ weapon: { damage: flat(1), melta: 2 }, options: { halfRange: true } }, [3, 4, 2]).killed).toBe(1)
  })
  it('melta adds no damage beyond half range', () => {
    expect(rolled({ weapon: { damage: flat(1), melta: 2 } }, [3, 4, 2]).killed).toBe(0)
  })
  it('lance improves the wound roll after a charge in melee', () => {
    expect(rolled({ weapon: { lance: true }, options: { phase: 'melee', charged: true } }, [3, 3, 2]).killed).toBe(1)
  })
  it('lance does not improve the wound roll without a charge', () => {
    expect(rolled({ weapon: { lance: true }, options: { phase: 'melee' } }, [3, 3]).damage).toBe(0)
  })
  it('rolls random attacks once per equipped weapon', () => {
    expect(rolled({ weapon: { count: 2, attacks: D3 } }, [1, 3, 4, 3, 3, 4, 3, 4, 2, 2, 2]).killed).toBe(3)
  })
  it('rolls random damage for each unsaved attack', () => {
    expect(rolled({ weapon: { damage: { dice: 1, sides: 6, bonus: 1 } } }, [3, 4, 2, 1]).killed).toBe(1)
  })
  it('does not re-roll an already re-rolled hit', () => {
    expect(rolled({ options: { hitReroll: 'failed' } }, [1, 1]).damage).toBe(0)
  })
  it('rolls Feel No Pain for each point of damage before discarding excess', () => {
    expect(rolled({ target: { feelNoPain: 5 } }, [3, 4, 2, 5, 5, 1])).toEqual({ damage: 1, killed: 0 })
  })
  it('does not spill devastating wounds onto another model', () => {
    expect(rolled({ weapon: { devastating: true } }, [3, 6])).toEqual({ damage: 2, killed: 1 })
  })
  it('caps wounds lost at the target size', () => {
    expect(rolled({ group: { models: 1 }, weapon: { attacks: flat(2) } }, [3, 4, 3, 4, 2, 2])).toEqual({ damage: 2, killed: 1 })
  })
  it('re-rolls a failed save against the group current when the saves are rolled', () => {
    expect(rolled({ group: { save: 4 }, target: { saveReroll: 'failed' } }, [3, 4, 2, 5]).damage).toBe(0)
  })
  it('re-rolls only a save of 1 when re-rolling ones', () => {
    expect(rolled({ group: { save: 4 }, target: { saveReroll: 'ones' } }, [3, 4, 2]).damage).toBe(2)
  })
  describe('mixed allocation groups', () => {
    it('resolves the lowest save rolls against the current group first', () => {
      expect(
        rolled({ target: { groups: [oneModel(), oneModel({ save: 2 })] }, weapon: { attacks: flat(2) } }, [3, 4, 3, 4, 6, 1]).killed,
      ).toBe(1)
    })
    it('wounds against the highest Toughness among the models on the battlefield', () => {
      expect(rolled({ target: { groups: [oneModel(), oneModel({ toughness: 8 })] } }, [3, 5]).damage).toBe(0)
    })
    it('drops to the next highest Toughness once the tougher group is destroyed', () => {
      const groups = [oneModel({ toughness: 8 }), oneModel()]
      expect(rolled({ target: { groups }, weapons: [gun({ strength: 8 }), gun()] }, [3, 4, 2, 3, 4, 2]).killed).toBe(2)
    })
    it('sizes the damage distribution from every group', () => {
      expect(calculateCombat(input({ target: { groups: [oneModel({ models: 2 }), oneModel({ wounds: 3 })] } })).damage).toHaveLength(6)
    })
  })
  it('calculates an independently derived one-attack kill probability exactly', () => {
    const result = calculateCombat(input())
    expect(result.kills[1]).toBeCloseTo((4 / 6) * (3 / 6), 12)
  })
  it('rejects unbounded simulation work', () => {
    expect(() => calculateCombat(input({ weapon: { count: 1000000 } }))).toThrow()
  })
  it('rejects an excessive combined workload even when each characteristic is valid', () => {
    expect(() => calculateCombat(input({ weapon: { count: 100, attacks: flat(100), devastating: true } }))).toThrow(
      'This attack is too large to simulate.',
    )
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
    expect(rolled({ target: { psychicFeelNoPain: 5 }, weapon: { psychic: true } }, [3, 4, 2, 5, 6, 3])).toEqual({ damage: 1, killed: 0 })
  })
  it('does not prevent ordinary wounds with a Psychic-only buff', () => {
    expect(rolled({ target: { psychicFeelNoPain: 5 } }, [3, 4, 2])).toEqual({ damage: 2, killed: 1 })
  })
  it('keeps a stronger unconditional defence against Psychic attacks', () => {
    expect(rolled({ target: { feelNoPain: 4, psychicFeelNoPain: 5 }, weapon: { psychic: true } }, [3, 4, 2, 4, 4, 4])).toEqual({
      damage: 0,
      killed: 0,
    })
  })
})

describe('exact calculation', () => {
  const weapon = (overrides: Partial<CombatWeapon> = {}) => weaponFixture({ attacks: flat(2), ap: -1, ...overrides })
  const squad = (overrides: Partial<CombatTargetGroup> = {}) => oneModel({ models: 5, save: 3, wounds: 2, ...overrides })
  const scenario = (
    target: Partial<CombatInput['target']>,
    weapons: CombatInput['weapons'],
    options: Partial<CombatOptions> = {},
    mortalWounds?: CombatInput['mortalWounds'],
  ): CombatInput => ({
    target: { groups: [squad()], feelNoPain: null, ...target },
    weapons,
    options: { ...DEFAULT_COMBAT_OPTIONS, ...options },
    ...(mortalWounds ? { mortalWounds } : {}),
  })
  it.each([
    [
      'Rapid Fire at half range',
      scenario({ groups: [squad({ models: 10 })] }, [weapon({ count: 10, attacks: flat(1), rapidFire: 1 })], { halfRange: true }),
    ],
    [
      'variable Sustained Hits with Lethal Hits and re-rolls',
      scenario({ groups: [squad({ models: 3, toughness: 5, save: 4 })] }, [
        weapon({
          count: 3,
          attacks: flat(3),
          sustained: D3,
          lethal: true,
          hitReroll: 'ones',
          woundReroll: 'failed',
          damage: { ...D3, bonus: 1 },
        }),
      ]),
    ],
    [
      'Devastating Wounds and critical AP against mixed saves',
      scenario({ groups: [squad({ models: 2 }), squad({ models: 3, save: 5, wounds: 1 })] }, [
        weapon({ count: 4, devastating: true, criticalAp: -2, damage: flat(2) }),
      ]),
    ],
    [
      'critical AP against mixed saves',
      scenario({ groups: [squad({ models: 2, save: 2 }), squad({ models: 3, save: 4 })] }, [weapon({ count: 6, criticalAp: -1 })]),
    ],
    [
      'mixed Toughness with failed-save re-rolls',
      scenario(
        { groups: [squad({ models: 1, toughness: 6, save: 2, invulnerable: 4, wounds: 5 }), squad({ models: 4 })], saveReroll: 'failed' },
        [weapon({ count: 5, strength: 5, ap: -2, damage: D6 })],
      ),
    ],
    [
      'save re-rolls of one with Feel No Pain and Torrent',
      scenario({ groups: [squad({ models: 6 })], saveReroll: 'ones', feelNoPain: 5 }, [
        weapon({ count: 3, attacks: flat(4), damage: flat(2) }),
        weapon({ attacks: { ...D6, dice: 2 }, torrent: true, strength: 5 }),
      ]),
    ],
    [
      'a wounded model with halved and reduced Melta damage',
      scenario(
        { groups: [squad({ models: 2, wounds: 6 })], damage: 2, feelNoPain: 5, damageDivisor: 2, damageReduction: 1, mortalFeelNoPain: 4 },
        [weapon({ count: 2, attacks: flat(3), damage: { ...D6, bonus: 1 }, devastating: true, damageReroll: 'ones', melta: D3 })],
        { halfRange: true },
      ),
    ],
    [
      'defences one of two weapons meets, on one of two groups',
      scenario(
        {
          groups: [
            squad({ models: 2, wounds: 3, weaponDefences: [{ key: 'ward', damageReduction: 1, invulnerable: 4, feelNoPain: 5 }] }),
            squad({ models: 2, wounds: 3 }),
          ],
        },
        [
          weapon({ count: 2, attacks: flat(2), ap: -2, damage: D3, devastating: true, meets: ['ward'] }),
          weapon({ count: 2, attacks: flat(2), ap: -2, damage: D3 }),
        ],
      ),
    ],
    [
      'separate mortal wounds before and after the attacks',
      scenario({ groups: [squad({ models: 4, wounds: 3 })], feelNoPain: 6 }, [weapon({ count: 2, attacks: flat(3), damage: D3 })], {}, [
        {
          timing: 'before',
          rolls: 3,
          outcomes: [
            { min: 4, max: 5, damage: flat(1) },
            { min: 6, max: 6, damage: D3 },
          ],
        },
        { timing: 'after', rolls: 2, psychic: true, outcomes: [{ min: 2, max: 6, damage: flat(1) }] },
      ]),
    ],
    [
      'spotted indirect fire with Blast, cover, Heavy and Psychic attacks',
      scenario(
        { groups: [squad({ models: 10, wounds: 1, save: 5 })] },
        [
          weapon({ count: 2, attacks: D6, blast: 1, indirectFire: true, heavy: true, hitModifier: -1, strength: 6 }),
          weapon({ count: 3, psychic: true, baseSkill: 3, skill: 4, ignoreHitModifiers: true }),
        ],
        { indirectFire: 'spotted', cover: true, heavy: true, hitModifier: -1 },
      ),
    ],
    [
      'a charging Lance with Twin-linked Anti and Cleave',
      scenario(
        { groups: [squad({ models: 3, toughness: 10, wounds: 8 })] },
        [
          weapon({
            count: 3,
            attacks: flat(4),
            strength: 6,
            ap: -2,
            damage: flat(2),
            lance: true,
            twinLinked: true,
            criticalWound: 4,
            devastating: true,
          }),
          weapon({ count: 3, attacks: flat(1), cleave: 1 }),
        ],
        { phase: 'melee', charged: true },
      ),
    ],
    [
      'successful-only critical thresholds with declined Lethal Hits',
      scenario(
        { groups: [squad({ save: 4 })] },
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

const zeroing = (when: ZeroDamage['when'], change: Partial<ZeroDamage> = {}): Pick<CombatTargetGroup, 'zeroDamage'> => ({
  zeroDamage: [{ use: 'Ward', when, attacks: 1, ...change }],
})

describe('exact calculation against every roll sequence', () => {
  const torrent = (overrides: Partial<CombatWeapon> = {}) => gun({ torrent: true, strength: 8, damage: flat(1), ...overrides })
  it.each<[string, Change]>([
    [
      'equal ordinary and critical saves against a changing group',
      {
        target: { groups: [oneModel(), oneModel({ save: 3, models: 2 })] },
        weapons: [torrent({ attacks: flat(3), criticalWound: 5, criticalAp: -1 })],
      },
    ],
    [
      'failed-save re-rolls judged by the group current when the pool is rolled',
      { target: { groups: [oneModel(), oneModel({ save: 2, models: 2 })], saveReroll: 'failed' }, weapons: [torrent(), torrent()] },
    ],
    [
      'devastating wounds changing the group before saves',
      {
        target: { groups: [oneModel({ wounds: 2 }), oneModel({ save: 3, wounds: 2 })], saveReroll: 'ones' },
        weapons: [torrent({ attacks: flat(2), devastating: true, criticalWound: 4, damage: flat(2) })],
      },
    ],
    [
      'wound rolls against the highest Toughness on the battlefield',
      {
        target: { groups: [oneModel({ save: 4 }), oneModel({ toughness: 8, save: 4 })] },
        weapons: [torrent({ strength: 4, attacks: flat(2) }), torrent({ strength: 4 })],
      },
    ],
    [
      'Sustained Hits and Lethal Hits with re-rolled hit rolls of one',
      {
        target: { groups: [oneModel({ wounds: 3, save: 5 })] },
        weapon: { skill: 4, lethal: true, sustained: 1, hitReroll: 'ones', damage: flat(2) },
      },
    ],
    [
      'Feel No Pain on each point of damage beyond the current model',
      { target: { groups: [oneModel({ wounds: 2, models: 2, save: 5 })], feelNoPain: 5 }, weapons: [torrent({ damage: flat(3) })] },
    ],
    [
      'a Command Re-roll spent on the first weapon to fail a hit roll',
      {
        target: { groups: [oneModel({ wounds: 3 })] },
        options: { commandReroll: 'hit' },
        weapons: [gun({ skill: 4, damage: flat(1) }), gun({ skill: 2, damage: flat(2) })],
      },
    ],
    [
      'a Command Re-roll on a wound roll among Sustained Hits and Lethal Hits',
      {
        target: { groups: [oneModel({ wounds: 3, save: 5 })] },
        weapon: { skill: 4, lethal: true, sustained: 1, damage: flat(1) },
        options: { commandReroll: 'wound' },
      },
    ],
    [
      'a Command Re-roll on a save that save re-rolls of one left alone',
      {
        target: { groups: [oneModel({ models: 2, wounds: 2, save: 4 })], saveReroll: 'ones' },
        options: { commandReroll: 'save' },
        weapons: [torrent({ attacks: flat(2) })],
      },
    ],
    [
      'a free damage re-roll judged by the wounds the current model has left',
      { target: { groups: [oneModel({ models: 2, wounds: 4 })], damage: 2 }, weapons: [torrent({ damage: D6, damageReroll: 'any' })] },
    ],
    [
      'a hit roll changed to an unmodified 6 by the first weapon to miss, with Lethal and Sustained Hits',
      {
        target: { groups: [oneModel({ wounds: 3, save: 5 })] },
        weapons: [
          gun({ skill: 4, lethal: true, sustained: 1, damage: flat(1), unmodifiedSix: 'hit' }),
          gun({ skill: 2, damage: flat(2), unmodifiedSix: 'hit' }),
        ],
      },
    ],
    [
      'a wound roll changed to an unmodified 6 with Devastating Wounds',
      {
        target: { groups: [oneModel({ wounds: 3, save: 3 })] },
        weapon: { torrent: true, attacks: flat(2), devastating: true, damage: flat(2), unmodifiedSix: 'wound' },
      },
    ],
    [
      'a Command Re-roll on an Attacks roll below its average',
      { target: { groups: [oneModel({ models: 3 })] }, options: { commandReroll: 'attacks' }, weapons: [torrent({ attacks: D3 })] },
    ],
    [
      'one hit and one wound re-roll spent across weapons among Sustained Hits',
      {
        target: { groups: [oneModel({ wounds: 3 })] },
        options: { singleRerolls: ['hit', 'wound'] },
        weapons: [gun({ skill: 4, sustained: 1, damage: flat(1) }), torrent({ strength: 4, damage: flat(2) })],
      },
    ],
    [
      'single-die hit and wound re-rolls with a Command Re-roll on the save',
      {
        target: { groups: [oneModel({ wounds: 2, save: 4 })] },
        weapon: { attacks: flat(2), skill: 4, lethal: true, damage: flat(1) },
        options: { singleRerolls: ['hit', 'wound'], commandReroll: 'save' },
      },
    ],
    [
      'a single-die hit re-roll beside a Command Re-roll on a hit roll',
      {
        target: { groups: [oneModel({ wounds: 3 })] },
        weapon: { attacks: flat(2), skill: 4, damage: flat(1) },
        options: { singleRerolls: ['hit'], commandReroll: 'hit' },
      },
    ],
    [
      'one damage re-roll spent across weapons on the first roll a fresh roll beats',
      {
        target: { groups: [oneModel({ models: 2, wounds: 4 })], damage: 1 },
        options: { singleRerolls: ['damage'] },
        weapons: [torrent({ damage: D3 }), torrent({ damage: { dice: 1, sides: 3, bonus: 1 } })],
      },
    ],
    [
      'one damage re-roll beside re-rolled damage rolls of one and a hit re-roll, with Devastating Wounds',
      {
        target: { groups: [oneModel({ wounds: 3, save: 4 })] },
        weapon: { skill: 4, strength: 8, devastating: true, criticalWound: 4, damage: D6, damageReroll: 'ones' },
        options: { singleRerolls: ['hit', 'damage'] },
      },
    ],
    ...(['allocated', 'saving-throw', 'failed-save'] as const).flatMap((when) =>
      [1, 2].map((attacks): [string, Change] => [
        `the first ${attacks} of three attacks changed to Damage 0, ${when}`,
        {
          target: { groups: [oneModel({ models: 2, wounds: 3, save: 4, ...zeroing(when, { attacks }) })] },
          weapons: [torrent({ attacks: flat(3), damage: flat(2) })],
        },
      ]),
    ),
    ...(['allocated', 'failed-save'] as const).flatMap((when): [string, Change][] => [
      [
        `Damage 0 with Devastating Wounds and D6 damage, ${when}`,
        {
          target: { groups: [oneModel({ wounds: 6, save: 4, ...zeroing(when) })] },
          weapons: [torrent({ attacks: flat(2), strength: 4, devastating: true, criticalWound: 5, damage: D6 })],
        },
      ],
      [
        `Damage 0 spent across two weapons beside a damage re-roll and re-rolled saves, ${when}`,
        {
          target: { groups: [oneModel({ models: 2, wounds: 2, save: 4, ...zeroing(when) })], saveReroll: 'ones' },
          options: { singleRerolls: ['damage'] },
          weapons: [torrent({ damage: D3 }), torrent({ damage: D3 })],
        },
      ],
      [
        `Damage 0 against damage reduction and a group whose save differs, ${when}`,
        {
          target: {
            groups: [oneModel({ save: 4, ...zeroing(when) }), oneModel({ save: 3, wounds: 2, ...zeroing(when) })],
            damageReduction: 1,
          },
          weapons: [torrent({ attacks: flat(3), criticalWound: 5, criticalAp: -1 })],
        },
      ],
    ]),
    [
      'Damage 0 for the last model alone beside one the whole target shares',
      {
        target: {
          groups: [
            oneModel({ save: 4, ...zeroing('failed-save') }),
            oneModel({
              save: 4,
              wounds: 3,
              zeroDamage: [...zeroing('failed-save').zeroDamage!, { use: 'Own', when: 'failed-save', attacks: 1 }],
            }),
          ],
        },
        weapons: [torrent({ attacks: flat(3), damage: flat(2) })],
      },
    ],
  ])(
    'matches %s',
    (_, change) => {
      const scenario = input(change)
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

describe('attacks changed to Damage 0', () => {
  it('cover an attack that allows no save only as it is allocated', () => {
    const scenario = (when: ZeroDamage['when']) =>
      input({ group: zeroing(when), weapon: { torrent: true, strength: 8, devastating: true, criticalWound: 2, damage: flat(2) } })
    expect(calculateCombat(scenario('failed-save')).meanDamage).toBeCloseTo((5 / 6) * 2)
    expect(calculateCombat(scenario('allocated')).meanDamage).toBe(0)
  })

  it('leave out the uncapped means of a lone model, whose use the models imagined beside it may not share', () => {
    const facing = (models: number) =>
      calculateCombat(
        input({ group: { models, wounds: 1, ...zeroing('failed-save') }, weapon: { torrent: true, strength: 8, attacks: flat(4) } }),
      )
    expect(facing(1).uncappedKills).toBeUndefined()
    // A unit of several shares its one use however many models it has: four attacks wound 10/3 times, and at least once all but 1/6⁴ of the time.
    expect(facing(2).uncappedKills).toBeCloseTo(10 / 3 - (1 - 1 / 6 ** 4))
  })

  it('leave mortal wounds alone', () => {
    const outcomes = [{ min: 1, max: 6, damage: flat(2) }]
    const scenario = input({ group: zeroing('allocated'), mortalWounds: [{ timing: 'before', rolls: 1, outcomes }] })
    expect(calculateCombat(scenario).meanDamage).toBeCloseTo(2)
  })

  it('come back in the next phase', () => {
    const phase = (kind: 'ranged' | 'melee') =>
      input({ group: { models: 20, ...zeroing('failed-save') }, weapon: { attacks: flat(3) }, options: { phase: kind } })
    const alone = calculateCombat(phase('ranged')).meanDamage
    expect(calculateCombatSequence([phase('ranged'), phase('melee')]).meanDamage).toBeCloseTo(2 * alone)
  })

  it.each(['allocated', 'failed-save'] as const)(
    'are counted over shooting and the fight together where they are the turn’s, %s',
    (when) => {
      const weapons = [gun({ torrent: true, attacks: flat(2), damage: flat(2) }), gun({ torrent: true, strength: 8, damage: D3 })]
      const phase = (kind: 'ranged' | 'melee', weapon: CombatWeapon) =>
        input({
          group: { models: 2, wounds: 3, save: 4, ...zeroing(when, { per: 'turn', attacks: 2 }) },
          weapons: [weapon],
          options: { phase: kind },
        })
      // Both phases then spend one allowance, as the same attacks in one phase do.
      const expected = enumerated({ ...phase('ranged', weapons[0]!), weapons })
      const combined = calculateCombatSequence([phase('ranged', weapons[0]!), phase('melee', weapons[1]!)]).damage
      expect(Math.max(...combined.map((weight, lost) => Math.abs(weight - (expected.get(lost) ?? 0))))).toBeLessThan(1e-10)
    },
  )

  it('keep each weapon’s steps adding up to the damage done', () => {
    const weapon = { attacks: flat(3), devastating: true, damage: D3 }
    const scenario = input({
      group: { save: 4, zeroDamage: [...zeroing('allocated').zeroDamage!, { use: 'Second', when: 'failed-save', attacks: 1 }] },
      weapons: [gun(weapon), gun({ ...weapon, strength: 8 })],
    })
    const { breakdown, meanDamage } = calculateCombat(scenario, undefined, { breakdown: true })
    expect(breakdown!.weapons.reduce((total, { damage }) => total + damage, 0)).toBeCloseTo(meanDamage, 12)
  })

  it.each([
    ['as they are allocated to only some of the models', [oneModel(), oneModel(zeroing('allocated'))], 'only some of the unit'],
    [
      'by a use each of several models has',
      [oneModel({ models: 2, ...zeroing('failed-save', { perModel: true }) })],
      'each of several models',
    ],
  ])('are refused %s', (_, groups, message) => {
    expect(() => calculateCombat(input({ target: { groups } }))).toThrow(message)
  })
})

/** Two 3+ to-hit, 4+ to-wound attacks of Damage 1 against unsaved one-wound models. */
const pair = (weapon: Partial<CombatWeapon> = {}, options: Partial<CombatOptions> = {}) =>
  input({ group: { wounds: 1 }, weapon: { attacks: flat(2), damage: flat(1), ...weapon }, options })
const distribution = (scenario: CombatInput) => calculateCombat(scenario).damage.slice(0, 3)

describe('a roll changed to an unmodified 6', () => {
  it('turns one failed hit roll into a hit', () => {
    // Two hits 8/9 of the time (a lone miss is changed), one hit otherwise; each hit then wounds on a 4+.
    expect(distribution(pair({ unmodifiedSix: 'hit' }))).toEqual([expect.closeTo(5 / 18), expect.closeTo(1 / 2), expect.closeTo(2 / 9)])
  })

  it('turns one failed wound roll into a wound', () => {
    // Two 4+ wound rolls: only both failing leaves one unwounded.
    expect(distribution(pair({ unmodifiedSix: 'wound', torrent: true }))).toEqual([
      expect.closeTo(0),
      expect.closeTo(1 / 4),
      expect.closeTo(3 / 4),
    ])
  })

  it('resolves the same after another attack that began alike and had no such change', () => {
    const plain = weaponFixture({ attacks: flat(2), skill: 4 })
    const attack = (second: Partial<CombatWeapon>) => input({ group: { wounds: 1 }, weapons: [plain, { ...plain, ...second }] })
    const attacks = [attack({ unmodifiedSix: 'hit' }), attack({}), attack({ unmodifiedSix: 'wound' })]
    for (const order of [attacks, attacks.toReversed()]) {
      const openings = combatOpenings()
      for (const scenario of order)
        expect(calculateCombatSequence([scenario], undefined, [], { openings })).toEqual(calculateCombatSequence([scenario]))
    }
  })

  it('takes a hit roll that a re-roll already failed', () => {
    // Re-rolling failed hits misses each attack 1/9; with two attacks, the change leaves a miss only when both fail.
    expect(calculateCombat(pair({ unmodifiedSix: 'hit', hitReroll: 'failed', strength: 8 })).meanDamage).toBeCloseTo((2 - 1 / 81) * (5 / 6))
  })

  it('makes the changed hit roll a Critical Hit', () => {
    // Hitting and wounding only on 6s, the changed miss wounds automatically through Lethal Hits whenever either attack misses.
    const scenario = pair({ unmodifiedSix: 'hit', lethal: true, strength: 1, skill: 6 })
    expect(calculateCombat(scenario).meanDamage).toBeCloseTo(2 / 6 + 35 / 36)
  })

  it('is refused alongside a Command Re-roll', () => {
    const scenario = pair({ unmodifiedSix: 'hit' }, { commandReroll: 'wound' })
    expect(() => calculateCombat(scenario)).toThrow('not calculated together')
  })

  it('is calculated beside the defender’s single save re-roll', () => {
    const scenario = pair({ unmodifiedSix: 'hit' }, { singleRerolls: ['save'] })
    expect(() => calculateCombat(scenario)).not.toThrow()
  })
})

describe('Command Re-roll', () => {
  it('re-rolls one failed hit roll', () => {
    // Hits: both 4/9 + one miss re-rolled 4/9 × 2/3 = 20/27; one 6/27; none 1/27. Each hit then wounds on a 4+.
    expect(distribution(pair({}, { commandReroll: 'hit' }))).toEqual([
      expect.closeTo(9 / 27),
      expect.closeTo(13 / 27),
      expect.closeTo(5 / 27),
    ])
  })

  it('re-rolls one failed wound roll', () => {
    expect(distribution(pair({ torrent: true }, { commandReroll: 'wound' }))).toEqual([
      expect.closeTo(1 / 8),
      expect.closeTo(3 / 8),
      expect.closeTo(1 / 2),
    ])
  })

  it('re-rolls one failed save', () => {
    const scenario = pair({ torrent: true }, { commandReroll: 'save' })
    scenario.target.groups[0]!.save = 4
    expect(distribution(scenario)).toEqual([expect.closeTo(24 / 32), expect.closeTo(7 / 32), expect.closeTo(1 / 32)])
  })

  it('re-rolls the first Attacks roll below its average', () => {
    // Two D6 rolls of 7 on average; when either shows 1–3 (3/4), one becomes a fresh 3.5 instead of 2.
    const scenario = pair({ torrent: true, strength: 8, count: 2, attacks: D6 }, { commandReroll: 'attacks' })
    scenario.target.groups[0]!.models = 20
    expect(calculateCombat(scenario).meanDamage).toBeCloseTo((7 + (3 / 4) * 1.5) * (5 / 6))
  })

  it('never re-rolls a hit roll another rule already re-rolled', () => {
    expect(distribution(pair({ hitReroll: 'failed' }, { commandReroll: 'hit' }))).toEqual(distribution(pair({ hitReroll: 'failed' })))
  })

  it('re-rolls a failed hit roll that re-rolling ones left alone', () => {
    // A 1 is re-rolled by the weapon and stands; a 2 is re-rolled by the Command Re-roll: 4/6 + 2 × 1/6 × 2/3 hit, then 2+ wounds.
    const scenario = pair({ hitReroll: 'ones', strength: 8, attacks: flat(1) }, { commandReroll: 'hit' })
    expect(calculateCombat(scenario).meanDamage).toBeCloseTo((8 / 9) * (5 / 6))
  })

  it('cannot re-roll hit rolls for indirect fire', () => {
    const scenario = pair({ indirectFire: true }, { commandReroll: 'hit' })
    scenario.options.indirectFire = 'spotted'
    const without = structuredClone(scenario)
    delete without.options.commandReroll
    expect(calculateCombat(scenario).damage).toEqual(calculateCombat(without).damage)
  })

  it('is spent once per phase in a sequence', () => {
    const melee = pair({ torrent: true }, { commandReroll: 'wound' })
    melee.options.phase = 'melee'
    melee.target.groups[0]!.models = 4
    const shooting = structuredClone(melee)
    shooting.options.phase = 'ranged'
    // Each phase alone loses 11/8 wounds on average; together nothing carries over before the four models run out.
    expect(calculateCombatSequence([shooting, melee]).meanDamage).toBeCloseTo(11 / 4)
  })

  it.each([
    ['damage roll', pair({}, { commandReroll: 'damage' }), 'damage roll'],
    ['several-dice Attacks roll', pair({ attacks: { dice: 2, sides: 6, bonus: 0 } }, { commandReroll: 'attacks' }), 'several dice'],
  ])('refuses a %s', (_, scenario, message) => {
    expect(() => calculateCombat(scenario)).toThrow(message)
  })

  it('refuses a save when the defence groups need different saves', () => {
    const scenario = pair({}, { commandReroll: 'save' })
    scenario.target.groups.push(oneModel({ save: 3, wounds: 3 }))
    expect(() => calculateCombat(scenario)).toThrow('save roll is not calculated')
  })

  it('refuses a save when critical wounds need a different save', () => {
    const scenario = pair({ criticalAp: -2, criticalWound: 5 }, { commandReroll: 'save' })
    scenario.target.groups[0]!.save = 3
    expect(() => calculateCombat(scenario)).toThrow('save roll is not calculated')
  })
})

describe('shooting followed by melee', () => {
  const phase = (kind: 'ranged' | 'melee', damage = 1) =>
    input({
      target: { groups: [oneModel({ wounds: 2 })] },
      weapon: { torrent: true, damage: flat(damage) },
      options: { phase: kind },
    })

  const thenMelee = (shooting: CombatInput) => {
    const melee = structuredClone(shooting)
    melee.options.phase = 'melee'
    return melee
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
    expect(calculateCombatSequence([shooting, thenMelee(shooting)]).wipe).toBeCloseTo(1 / 4)
  })

  it('preserves existing wounds and applies each phase’s defences', () => {
    const shooting = phase('ranged')
    shooting.target.groups[0]!.wounds = 3
    shooting.target.damage = 1
    const melee = thenMelee(shooting)
    melee.target.feelNoPain = 4
    expect(calculateCombatSequence([shooting, melee]).wipe).toBeCloseTo(1 / 8)
  })

  it('uses the surviving allocation group’s defences for melee', () => {
    const shooting = phase('ranged')
    shooting.target.groups = [oneModel({ toughness: 8 }), oneModel()]
    expect(calculateCombatSequence([shooting, thenMelee(shooting)]).wipe).toBeCloseTo(1 / 12)
  })

  it('wounds against the Toughness a leader keeps once its bodyguards are destroyed', () => {
    const shooting = phase('ranged')
    shooting.weapons[0]!.strength = 16
    shooting.target.groups = [oneModel({ unit: 'guard', toughness: 8 }), oneModel({ unit: 'leader', toughness: 8, wounds: 3 })]
    const melee = thenMelee(shooting)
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
    const melee = thenMelee(shooting)
    melee.weapons[0]!.cleave = 1
    expect(calculateCombatSequence([shooting, melee]).meanKills).toBeCloseTo(1.25)
  })

  it('includes mortal wounds before and after phase attacks', () => {
    const shooting = phase('ranged')
    shooting.weapons = []
    shooting.mortalWounds = [{ timing: 'after', rolls: 1, outcomes: [{ min: 1, max: 6, damage: flat(1) }] }]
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
    const target = { groups: [oneModel({ models, toughness: 6, save: 3, wounds: 3 })] }
    return [
      input({ target, weapon: { attacks: D3, skill: 2, strength: 12, ap: -3 } }),
      input({ target, weapon: { attacks: flat(6), skill: 2, strength: 14, ap: -4 }, options: { phase: 'melee' } }),
    ]
  }

  it('averages every model the attacks would destroy, beyond the size of the target', () => {
    expect(calculateCombatSequence(nightbringer(3)).uncappedKills).toBeCloseTo(2 * (5 / 6) ** 3 + 6 * (5 / 6) ** 2)
  })

  it('does not change with the size of the target', () => {
    expect(calculateCombatSequence(nightbringer(4)).uncappedKills).toBeCloseTo(calculateCombatSequence(nightbringer(3)).uncappedKills!)
  })

  it('equals the models and wounds lost when the attacks cannot destroy the target', () => {
    const result = calculateCombat(input())
    expect([result.uncappedKills, result.uncappedDamage]).toEqual([result.meanKills, result.meanDamage])
  })

  it('averages damage past the total wounds, losing only what overkills each model', () => {
    expect(calculateCombat(input({ group: { models: 1 }, weapon: { attacks: flat(20) } })).uncappedDamage).toBeCloseTo(
      20 * (2 / 3) * (1 / 2) * 2,
    )
  })

  it('counts Blast attacks against the real target size', () => {
    expect(
      calculateCombat(input({ group: { wounds: 1 }, weapon: { count: 5, blast: 1, torrent: true, strength: 8, damage: flat(1) } }))
        .uncappedKills,
    ).toBeCloseTo(10 * (5 / 6))
  })

  it('is omitted for a target with more than one defence profile', () => {
    const scenario = input()
    scenario.target.groups.push(oneModel({ save: 3, wounds: 4 }))
    expect(calculateCombat(scenario).uncappedKills).toBeUndefined()
  })

  const horde = (weapon: Partial<CombatWeapon>) =>
    input({ group: { wounds: 1 }, weapon: { count: 2, attacks: flat(60), strength: 8, ...weapon } })

  it('is omitted when the model limit could hide kills', () => {
    expect(calculateCombat(horde({ torrent: true })).uncappedKills).toBeUndefined()
  })

  it('remains when the attacks cannot plausibly reach the model limit', () => {
    expect(calculateCombat(horde({ skill: 6 })).uncappedKills).toBeCloseTo(120 * (1 / 6) * (5 / 6))
  })
})

it('takes as many single re-rolls as a unit’s rules stack, as five from two rules', () => {
  expect(combatSchema.safeParse(input({ options: { singleRerolls: ['hit', 'hit', 'wound', 'wound', 'damage'] } })).success).toBe(true)
})

describe('what each weapon’s attacks come to', () => {
  const breakdown = (scenario: CombatInput) => calculateCombat(scenario, undefined, { breakdown: true }).breakdown!

  it('is the mean of each step, with the extra hits and wounds its abilities give', () => {
    // Of six 3+ attacks, three hit, one is a critical that hits twice and wounds once by Lethal Hits. The four other hits
    // wound on a 4+, and a third of those wounds are Devastating; a 3+ save stops two thirds of the rest.
    const scenario = input({
      group: { models: 20, save: 3 },
      weapon: { count: 6, sustained: 1, lethal: true, devastating: true, damage: flat(1) },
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
    const flamer = gun({ count: 2, strength: 8, torrent: true })
    const [first, second] = breakdown(input({ group: { models: 1, wounds: 1 }, weapons: [flamer, flamer] })).weapons
    expect(first!.unsaved).toBeCloseTo(5 / 3, 9)
    expect(first!.damage).toBeCloseTo(35 / 36, 9)
    expect(second!.attacks).toBeCloseTo(2 / 36, 9)
    expect(second!.damage).toBeCloseTo(35 / 36 ** 2, 9)
  })

  it('adds up to the headline with mixed saves, a re-roll and mortal wounds, and names each weapon by its place', () => {
    const scenario = input({
      target: { groups: [oneModel({ models: 2, save: 3, wounds: 2 }), oneModel({ toughness: 5, save: 2, invulnerable: 4, wounds: 4 })] },
      weapons: [
        gun({ count: 9, range: 12 }),
        gun({ count: 10, ap: -1, damage: flat(1) }),
        gun({ count: 3, strength: 8, ap: -3, devastating: true, damage: D6 }),
      ],
      options: { distance: 18, commandReroll: 'wound' },
      mortalWounds: [{ timing: 'after', rolls: 2, outcomes: [{ min: 4, max: 6, damage: D3 }] }],
    })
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
  const hits = (weapon: Partial<CombatWeapon>, options: Partial<CombatOptions>) =>
    calculateCombat(input({ weapon: { attacks: flat(12), ...weapon }, options }), undefined, { breakdown: true }).breakdown!.weapons[0]
      ?.hits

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
    const wounds = (lethal: boolean) => calculateCombat(input({ weapon: { lethal, strength: 2 }, options: { snapShooting: 6 } })).meanDamage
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
  const outcomes = [{ min: 1, max: 6, damage: flat(3) }]
  const struck = (order: ['Squad', 'Leader'] | ['Leader', 'Squad'], ability: object = { withAttacks: true }) => {
    const shared = { unit: 'Squad', feelNoPainSources: [{ unit: 'Leader', value: 5 }] }
    const groups = order.map((unit) => oneModel({ models: 2, wounds: 2, ...(unit === 'Squad' ? shared : { unit }) }))
    return calculateCombat(input({ target: { groups }, weapons: [], mortalWounds: [{ timing: 'after', rolls: 1, outcomes, ...ability }] }))
  }
  it('rolls it against each while its source falls last', () => expect(struck(['Squad', 'Leader']).meanDamage).toBeCloseTo(2, 9))
  it('refuses where the source can fall first, and any that come apart from attacks', () => {
    expect(() => struck(['Leader', 'Squad'])).toThrow('Shared Feel No Pain')
    expect(() => struck(['Squad', 'Leader'], {})).toThrow('Shared Feel No Pain')
  })
})
