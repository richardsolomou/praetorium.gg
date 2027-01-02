import { z } from 'zod'
import { RecentlyUsed, remember, sameSet } from './collections'

export const MAX_COMBAT_MODELS = 100
/** Each unit adds a weapon-choice search's matchups, so a sequence takes a handful. */
export const MAX_FOCUS_FIRE_ATTACKERS = 6
export const MAX_MORTAL_ABILITIES = 20
export const COMBAT_PHASES = ['ranged', 'melee'] as const
export type CombatPhase = (typeof COMBAT_PHASES)[number]

export const ATTACK_ROLL = { failsOn: 1, criticalOn: 6, maxModifier: 1 } as const
export const DOUBLE_STRENGTH_RATIO = 2
export const ATTACK_SKILL = { best: 2, worst: 6 } as const
export const BEST_SAVE = 2
export const PLUNGING_FIRE = { phase: 'ranged', improveBy: 1 } as const
export const INDIRECT_SHOOTING = { hitsOn: { unobserved: 6, spotted: 4 }, cover: true, rerolls: false }
export const GROUPED_ATTACK_DICE = { perModels: 5, rounding: 'down' } as const
const roundAttackDice = { down: Math.floor, up: Math.ceil }[GROUPED_ATTACK_DICE.rounding]

const diceSchema = z.object({ dice: z.int().min(0).max(10), sides: z.union([z.literal(3), z.literal(6)]), bonus: z.int().min(0).max(100) })
const amountSchema = z.union([z.int().min(0).max(100), diceSchema])
const rollTarget = z.int().min(2).max(6)
const invulnerableTarget = z.int().min(BEST_SAVE).max(6)
/** Compact releases and frozen combat readings made before the Snap Shooting record was carried. */
export const LEGACY_SNAP_SHOOTING = { hitsOn: 6, range: 24 } as const
export const snapShootingProfileSchema = z.strictObject({ hitsOn: rollTarget, range: z.int().min(1).max(999) })
export type SnapShootingProfile = z.infer<typeof snapShootingProfileSchema>
const reroll = z.enum(['none', 'ones', 'failed'])
const modifier = z.int().min(-100).max(100)
const mortalWoundsSchema = z
  .object({
    timing: z.enum(['before', 'after']),
    rolls: z.int().min(1).max(100),
    /** The most all the rolls together can inflict. */
    limit: z.int().min(1).max(100).optional(),
    psychic: z.boolean().optional(),
    /** They come of attacking the target, so one beyond `range` inches suffers none. */
    withAttacks: z.literal(true).optional(),
    range: z.int().min(1).max(999).optional(),
    outcomes: z
      .array(z.object({ min: z.int().min(1).max(6), max: z.int().min(1).max(6), damage: diceSchema }))
      .min(1)
      .max(6),
  })
  .refine(
    ({ outcomes }) =>
      outcomes.every(
        (outcome, index) =>
          outcome.min <= outcome.max &&
          outcomes.slice(0, index).every((previous) => outcome.min > previous.max || outcome.max < previous.min),
      ),
    'Mortal-wound outcomes must not overlap.',
  )

const weaponDefenceSchema = z.object({
  /** Holds against the weapons whose `meets` names it. */
  key: z.string().max(2_000),
  invulnerable: invulnerableTarget.optional(),
  feelNoPain: rollTarget.optional(),
  psychicFeelNoPain: rollTarget.optional(),
  mortalFeelNoPain: rollTarget.optional(),
  damageReduction: z.int().min(1).max(100).optional(),
  damageDivisor: z.int().min(1).max(16).optional(),
})

const targetGroupSchema = z.object({
  models: z.int().min(1).max(MAX_COMBAT_MODELS),
  toughness: z.int().min(1).max(100),
  save: z.int().min(BEST_SAVE).max(7),
  invulnerable: invulnerableTarget.nullable(),
  wounds: z.int().min(1).max(100),
  feelNoPain: rollTarget.nullable().optional(),
  psychicFeelNoPain: rollTarget.nullable().optional(),
  mortalFeelNoPain: rollTarget.nullable().optional(),
  damageDivisor: z.int().min(1).max(16).optional(),
  damageReduction: z.int().min(0).max(100).optional(),
  damage: z.int().min(0).max(99).optional(),
  bodyguard: z.boolean().optional(),
  character: z.boolean().optional(),
  unit: z.string().max(400).optional(),
  actor: z.int().nonnegative().optional(),
  feelNoPainSources: z
    .array(
      z.object({ unit: z.string().max(400), value: rollTarget, actor: z.int().nonnegative().optional(), record: z.string().optional() }),
    )
    .max(8)
    .optional(),
  /**
   * The phase's changes of an attack's Damage to 0 that can cover this group's models. Groups naming the same `use` share its `attacks`,
   * and each is spent on the first attack `when` allows (`zeroDamageUses`).
   */
  zeroDamage: z
    .array(
      z.object({
        use: z.string().max(2_000),
        when: z.enum(['allocated', 'saving-throw', 'failed-save']),
        attacks: z.int().min(1),
        /** Counted over the shooting and fight phases of a turn together, rather than in each. */
        per: z.literal('turn').optional(),
        /** Each model has a use of its own, which no count shared by a group can follow. */
        perModel: z.literal(true).optional(),
      }),
    )
    .max(20)
    .optional(),
  /** Defences against some weapons alone, as one less Damage from attacks that aren't Psychic (`facedBy`). */
  weaponDefences: z.array(weaponDefenceSchema).max(20).optional(),
})

export const combatSchema = z.object({
  target: z.object({
    /** In the order attacks are allocated to them (05.03). */
    groups: z
      .array(targetGroupSchema)
      .min(1)
      .max(20)
      .refine((groups) => groups.reduce((total, group) => total + group.models, 0) <= MAX_COMBAT_MODELS, 'The target has too many models.'),
    feelNoPain: rollTarget.nullable(),
    psychicFeelNoPain: rollTarget.nullable().optional(),
    mortalFeelNoPain: rollTarget.nullable().optional(),
    damageDivisor: z.int().min(1).max(16).optional(),
    damageReduction: z.int().min(0).max(100).optional(),
    damage: z.int().min(0).max(99).optional(),
    saveReroll: reroll.optional(),
  }),
  weapons: z
    .array(
      z.object({
        count: z.int().min(1).max(100),
        attacks: diceSchema,
        /** Up to one step past 2+ or 6+, since Cover and Plunging Fire change it before that limit. */
        skill: z.int().min(1).max(7),
        strength: z.int().min(1).max(100),
        ap: z.int().min(-10).max(0),
        damage: diceSchema,
        damageReroll: z.enum(['ones', 'any']).optional(),
        torrent: z.boolean(),
        lethal: z.boolean(),
        sustained: amountSchema,
        devastating: z.boolean(),
        criticalWound: rollTarget,
        criticalHit: rollTarget.optional(),
        successfulCriticalHit: rollTarget.optional(),
        successfulCriticalWound: rollTarget.optional(),
        allHitsCritical: z.boolean().optional(),
        /** The critical threshold that Conversion lowers beyond its distance (`conversionAt`). */
        conversion: z.enum(['criticalHit', 'successfulCriticalHit']).optional(),
        /** Its Conversion variant's distance and roll; without them, half its Range and a 4+ (`withConversion`). */
        conversionAt: z.object({ beyondInches: z.int().min(1), criticalHit: rollTarget }).optional(),
        /** The phase's one change of a failed roll to an unmodified 6, which this weapon's attacks can take. */
        unmodifiedSix: z.enum(['hit', 'wound']).optional(),
        criticalAp: z.int().min(-10).max(10).optional(),
        ignoreHitModifiers: z.boolean().optional(),
        ignoreWoundModifiers: z.boolean().optional(),
        ignoreSkillModifiers: z.boolean().optional(),
        baseSkill: rollTarget.optional(),
        positiveHitModifier: modifier.optional(),
        positiveWoundModifier: modifier.optional(),
        hitModifier: modifier.optional(),
        woundModifier: modifier.optional(),
        strongerWoundModifier: modifier.optional(),
        notStrongerWoundModifier: modifier.optional(),
        doubleStrengthWoundModifier: modifier.optional(),
        hitReroll: reroll.optional(),
        woundReroll: reroll.optional(),
        twinLinked: z.boolean(),
        ignoresCover: z.boolean(),
        indirectFire: z.boolean().optional(),
        psychic: z.boolean(),
        blast: z.int().min(0).max(10),
        cleave: z.int().min(0).max(10).optional(),
        oneShot: z.boolean().optional(),
        rapidFire: amountSchema,
        melta: amountSchema,
        heavy: z.boolean(),
        lance: z.boolean(),
        /** In inches, which `options.distance` measures against. */
        range: z.int().min(1).max(999).optional(),
        /** The target's `weaponDefences` that hold against it. */
        meets: z.array(z.string().max(2_000)).max(20).optional(),
      }),
    )
    .min(0)
    .max(60),
  mortalWounds: z.array(mortalWoundsSchema).max(MAX_MORTAL_ABILITIES).optional(),
  options: z.object({
    phase: z.enum(COMBAT_PHASES),
    cover: z.boolean(),
    /** [Ignores Cover] has no effect against a target with Stealth (Core Rules 24.18), so its cover holds. */
    stealth: z.boolean().optional(),
    indirectFire: z.enum(['direct', 'unobserved', 'spotted']).optional(),
    /** Plunging Fire (Core Rules 22.05) improves BS by 1. */
    plungingFire: z.boolean().optional(),
    /** Only an unmodified Hit roll of this or more hits, never re-rolled nor a Critical Hit. */
    snapShooting: rollTarget.optional(),
    snapShootingRange: snapShootingProfileSchema.shape.range.optional(),
    /** The farthest in inches a model can make ranged attacks from, by the target's own rule. */
    targetableWithin: z.int().min(1).max(200).optional(),
    halfRange: z.boolean(),
    /** In inches; weapons that cannot reach it stay out, and each reads half range from its own Range. */
    distance: z.int().min(1).max(200).optional(),
    heavy: z.boolean(),
    charged: z.boolean(),
    hitModifier: modifier,
    psychicHitModifier: z.int().min(0).max(100).optional(),
    positiveWoundModifier: modifier.optional(),
    woundModifier: modifier,
    hitReroll: reroll,
    woundReroll: reroll,
    lethal: z.boolean(),
    commandReroll: z.enum(['attacks', 'hit', 'wound', 'save', 'damage']).optional(),
    /** One die of each kind that either unit's rules, or the defender's Command Re-roll, re-rolls this phase. */
    singleRerolls: z
      .array(z.enum(['hit', 'wound', 'damage', 'save']))
      .max(12)
      .optional(),
  }),
})

export type CombatInput = z.infer<typeof combatSchema>
export type CombatTargetGroup = CombatInput['target']['groups'][number]
export type CombatWeapon = CombatInput['weapons'][number]
export type CombatWeaponDefence = z.infer<typeof weaponDefenceSchema>
export type CombatOptions = CombatInput['options']
export type DiceExpression = z.infer<typeof diceSchema>
export type CombatResult = {
  kills: number[]
  damage: number[]
  meanKills: number
  meanDamage: number
  wipe: number
  /** Mean models destroyed if a single-profile target had enough models to absorb every attack. */
  uncappedKills?: number
  /** On that same target: nothing is lost to its total wounds, but damage past a model's last wound still is. */
  uncappedDamage?: number
  /** For one phase alone, when asked for. */
  breakdown?: CombatBreakdown
}
/** Exact means; a weapon whose target was already destroyed is left out, but once it attacks its whole pool is rolled. */
export type CombatWeaponSteps = {
  attacks: number
  /** Sustained Hits included. */
  hits: number
  /** Those that need no roll included. */
  wounds: number
  /**
   * Those that allow no save included, but not one whose Damage a rule made 0 as it was allocated; dice left once the target is destroyed
   * meet its last model's save.
   */
  unsaved: number
  /** Wounds the target loses, so damage past a model's or the target's last wound is not counted. */
  damage: number
}
export type CombatBreakdown = {
  /** In the order they attack; `weapon` is its place in the calculation's weapons. */
  weapons: (CombatWeaponSteps & { weapon: number })[]
  /** Those inflicted apart from the weapons, which with every weapon's damage make `meanDamage`. */
  mortalWounds: number
}
export const rerollRank = { none: 0, ones: 1, failed: 2 } as const

export const DEFAULT_COMBAT_OPTIONS: CombatOptions = {
  phase: 'ranged',
  cover: false,
  indirectFire: 'direct',
  halfRange: false,
  heavy: false,
  charged: false,
  hitModifier: 0,
  woundModifier: 0,
  hitReroll: 'none',
  woundReroll: 'none',
  lethal: true,
}

/** A few cards print a dash for none. */
export const printedArmourPenetration = (value: string) => (value.trim() === '-' ? '0' : value)

export function diceExpression(value: string): DiceExpression | null {
  const text = value.replaceAll(/\s/g, '').toUpperCase()
  const match = /^(?:(\d*)D([36])(?:\+(\d+))?|(\d+))$/.exec(text)
  if (!match) return null
  const parsed = diceSchema.safeParse({
    dice: match[2] ? Number(match[1] || 1) : 0,
    sides: Number(match[2] ?? 6),
    bonus: Number(match[3] ?? match[4] ?? 0),
  })
  return parsed.success ? parsed.data : null
}

export const targetModels = (target: CombatInput['target']) => target.groups.reduce((total, group) => total + group.models, 0)
export const targetWounds = (target: CombatInput['target']) =>
  target.groups.reduce((total, group) => total + group.models * group.wounds - (group.damage ?? 0), 0) - (target.damage ?? 0)

export function woundTarget(strength: number, toughness: number) {
  return strength >= toughness * DOUBLE_STRENGTH_RATIO
    ? 2
    : strength > toughness
      ? 3
      : strength === toughness
        ? 4
        : strength * DOUBLE_STRENGTH_RATIO <= toughness
          ? 6
          : 5
}

const cappedModifier = (value: number) => Math.max(-ATTACK_ROLL.maxModifier, Math.min(ATTACK_ROLL.maxModifier, value))
const maximum = (expression: DiceExpression | number) =>
  typeof expression === 'number' ? expression : expression.dice * expression.sides + expression.bonus
export const bestReroll = (first: CombatOptions['hitReroll'], second?: CombatOptions['hitReroll']) =>
  first === 'failed' || second === 'failed' ? 'failed' : first === 'ones' || second === 'ones' ? 'ones' : 'none'
export const rollSucceeds = (value: number, target: number, bonus: number, critical: number, minimum: number) =>
  value >= minimum && (value >= critical || value + bonus >= target)
export const saveSucceeds = (value: number, critical: boolean, group: CombatTargetGroup, weapon: CombatWeapon) =>
  value !== 1 &&
  (value + weapon.ap + (critical ? (weapon.criticalAp ?? 0) : 0) >= group.save ||
    (group.invulnerable !== null && value >= group.invulnerable))

const lowest = (...rolls: (number | null | undefined)[]) => {
  const best = Math.min(...rolls.map((roll) => roll ?? 7))
  return best === 7 ? null : best
}

/** The target as one weapon meets it, with the `weaponDefences` that hold against it counted in each group's own. */
export function facedBy(target: CombatInput['target'], weapon: Pick<CombatWeapon, 'meets'>): CombatInput['target'] {
  const { meets } = weapon
  const holding = (group: CombatTargetGroup) => group.weaponDefences?.filter(({ key }) => meets?.includes(key)) ?? []
  if (!meets || !target.groups.some((group) => holding(group).length)) return target
  return {
    ...target,
    groups: target.groups.map((group) => {
      const held = holding(group)
      if (!held.length) return group
      const best = (field: 'feelNoPain' | 'psychicFeelNoPain' | 'mortalFeelNoPain') =>
        lowest(group[field] === undefined ? target[field] : group[field], ...held.map((defence) => defence[field]))
      return {
        ...group,
        invulnerable: lowest(group.invulnerable, ...held.map((defence) => defence.invulnerable)),
        feelNoPain: best('feelNoPain'),
        psychicFeelNoPain: best('psychicFeelNoPain'),
        mortalFeelNoPain: best('mortalFeelNoPain'),
        damageReduction: held.reduce(
          (total, defence) => total + (defence.damageReduction ?? 0),
          group.damageReduction ?? target.damageReduction ?? 0,
        ),
        damageDivisor: Math.max(group.damageDivisor ?? target.damageDivisor ?? 1, ...held.map((defence) => defence.damageDivisor ?? 1)),
      }
    }),
  }
}

function hitRolls(weapon: CombatWeapon, options: CombatOptions) {
  const ranged = options.phase === 'ranged'
  if (ranged && options.snapShooting)
    return { skill: options.snapShooting, hitBonus: 0, hitMinimum: options.snapShooting, rerolls: false, criticals: false }
  const indirect =
    ranged && weapon.indirectFire === true && (options.indirectFire === 'unobserved' || options.indirectFire === 'spotted')
      ? options.indirectFire
      : undefined
  // [Ignores Cover] has no effect against a target with Stealth (Core Rules 24.18), whatever gives it cover.
  const cover =
    ranged &&
    (options.cover || (indirect !== undefined && INDIRECT_SHOOTING.cover)) &&
    (!weapon.ignoresCover || options.stealth === true) &&
    !weapon.psychic
  // Plunging Fire needs a target its attacker sees, which Indirect Fire does without.
  const plunging = options.phase === PLUNGING_FIRE.phase && options.plungingFire === true && !indirect ? PLUNGING_FIRE.improveBy : 0
  // Clamped once after every change, so a step past 2+ still offsets Cover; a rule's own change is clamped earlier
  // (`adjustedCharacteristic`).
  const skill = Math.max(
    ATTACK_SKILL.best,
    Math.min(
      ATTACK_SKILL.worst,
      (weapon.ignoreSkillModifiers || (ranged && weapon.psychic)
        ? Math.min(weapon.baseSkill ?? weapon.skill, weapon.skill)
        : weapon.skill + Number(cover)) - plunging,
    ),
  )
  const hitBonus = cappedModifier(
    (weapon.psychic || weapon.ignoreHitModifiers ? (options.psychicHitModifier ?? Math.max(0, options.hitModifier)) : options.hitModifier) +
      Number(ranged && weapon.heavy && options.heavy) +
      (weapon.psychic || weapon.ignoreHitModifiers
        ? (weapon.positiveHitModifier ?? Math.max(0, weapon.hitModifier ?? 0))
        : (weapon.hitModifier ?? 0)),
  )
  const hitMinimum = indirect ? INDIRECT_SHOOTING.hitsOn[indirect] : ATTACK_ROLL.failsOn + 1
  // Indirect fire forbids re-rolling hit rolls, single-die re-rolls included.
  return { skill, hitBonus, hitMinimum, rerolls: !indirect || INDIRECT_SHOOTING.rerolls, criticals: true }
}

export function attackRolls(weapon: CombatWeapon, options: CombatOptions, toughness: number) {
  const ranged = options.phase === 'ranged'
  const woundBonus = cappedModifier(
    (weapon.ignoreWoundModifiers ? (options.positiveWoundModifier ?? Math.max(0, options.woundModifier)) : options.woundModifier) +
      (weapon.ignoreWoundModifiers
        ? (weapon.positiveWoundModifier ?? Math.max(0, weapon.woundModifier ?? 0))
        : (weapon.woundModifier ?? 0)) +
      (weapon.strength > toughness
        ? weapon.ignoreWoundModifiers
          ? Math.max(0, weapon.strongerWoundModifier ?? 0)
          : (weapon.strongerWoundModifier ?? 0)
        : 0) +
      (weapon.strength >= toughness * DOUBLE_STRENGTH_RATIO
        ? weapon.ignoreWoundModifiers
          ? Math.max(0, weapon.doubleStrengthWoundModifier ?? 0)
          : (weapon.doubleStrengthWoundModifier ?? 0)
        : 0) +
      (weapon.strength <= toughness
        ? weapon.ignoreWoundModifiers
          ? Math.max(0, weapon.notStrongerWoundModifier ?? 0)
          : (weapon.notStrongerWoundModifier ?? 0)
        : 0) +
      Number(!ranged && weapon.lance && options.charged),
  )
  return { ...hitRolls(weapon, options), woundBonus, wound: woundTarget(weapon.strength, toughness) }
}

const criticalThreshold = (weapon: CombatWeapon, kind: 'hit' | 'wound') =>
  kind === 'hit' ? (weapon.criticalHit ?? ATTACK_ROLL.criticalOn) : weapon.criticalWound

/** Null for a weapon that never rolls to hit. */
export function hitRollNeeded(weapon: CombatWeapon, options: CombatOptions) {
  if (weapon.torrent) return null
  const { skill, hitBonus, hitMinimum } = hitRolls(weapon, options)
  return [2, 3, 4, 5, 6].find((value) => rollSucceeds(value, skill, hitBonus, criticalThreshold(weapon, 'hit'), hitMinimum)) ?? null
}

/** Whether changing a critical threshold changes any possible roll in this matchup. */
export function criticalThresholdMatters(current: CombatInput, previous: CombatInput, kind: 'hit' | 'wound') {
  return current.weapons.some((weapon, index) => {
    const before = previous.weapons[index]
    if (!before || (weapon.torrent && kind === 'hit')) return false
    const threshold = criticalThreshold(weapon, kind)
    const oldThreshold = criticalThreshold(before, kind)
    // The roll a success is critical on, as most Conversion weapons lower it.
    const successful = kind === 'hit' ? 'successfulCriticalHit' : 'successfulCriticalWound'
    if (threshold === oldThreshold && weapon[successful] === before[successful]) return false
    return current.target.groups.some((group) => {
      const rolls = attackRolls(weapon, current.options, group.toughness)
      const target = kind === 'hit' ? rolls.skill : rolls.wound
      const bonus = kind === 'hit' ? rolls.hitBonus : rolls.woundBonus
      const minimum = kind === 'hit' ? rolls.hitMinimum : ATTACK_ROLL.failsOn + 1
      for (let value = 2; value <= 6; value++) {
        const success = (critical: number) => rollSucceeds(value, target, bonus, critical, minimum)
        if (success(threshold) !== success(oldThreshold)) return true
        if (!success(threshold)) continue
        const critical = (by: CombatWeapon, limit: number) =>
          value >= limit || Boolean(kind === 'hit' && by.allHitsCritical) || value >= (by[successful] ?? Infinity)
        if (critical(weapon, threshold) === critical(before, oldThreshold)) continue
        if (kind === 'hit' && ((weapon.lethal && current.options.lethal) || maximum(weapon.sustained) > 0)) return true
        if (kind === 'wound' && (weapon.devastating || Boolean(weapon.criticalAp))) return true
      }
      return false
    })
  })
}

/** What changes a Hit roll or what one scores. */
export const SNAP_SHOOTING_IGNORES = {
  options: ['hitModifier', 'psychicHitModifier', 'hitReroll', 'cover', 'stealth', 'plungingFire', 'heavy', 'indirectFire', 'lethal'],
  weapon: ['skill', 'criticalHit', 'sustained', 'lethal'],
} as const

export function rerollAdjustmentMatters(current: CombatInput, previous: CombatInput, kind: 'hit' | 'wound') {
  return current.weapons.some((weapon, index) => {
    if (kind === 'hit' && weapon.torrent) return false
    const before = previous.weapons[index]
    if (!before) return false
    const effective = (input: CombatInput, own: CombatWeapon) => {
      const option = kind === 'hit' ? input.options.hitReroll : input.options.woundReroll
      const printed = kind === 'hit' ? own.hitReroll : own.twinLinked ? 'failed' : own.woundReroll
      return Math.max(rerollRank[option], rerollRank[printed ?? 'none'])
    }
    return effective(current, weapon) !== effective(previous, before)
  })
}

export function rollAdjustmentMatters(current: CombatInput, previous: CombatInput, kind: 'hit' | 'wound') {
  return current.weapons.some((weapon, index) => {
    const before = previous.weapons[index]
    if (!before || (kind === 'hit' && weapon.torrent)) return false
    return current.target.groups.some((group, groupIndex) => {
      const now = attackRolls(weapon, current.options, group.toughness)
      const old = attackRolls(before, previous.options, previous.target.groups[groupIndex]?.toughness ?? group.toughness)
      const target = kind === 'hit' ? now.skill : now.wound
      const oldTarget = kind === 'hit' ? old.skill : old.wound
      const bonus = kind === 'hit' ? now.hitBonus : now.woundBonus
      const oldBonus = kind === 'hit' ? old.hitBonus : old.woundBonus
      const threshold = criticalThreshold(weapon, kind)
      const oldThreshold = criticalThreshold(before, kind)
      const minimum = kind === 'hit' ? now.hitMinimum : ATTACK_ROLL.failsOn + 1
      const oldMinimum = kind === 'hit' ? old.hitMinimum : 2
      return [2, 3, 4, 5, 6].some(
        (value) =>
          rollSucceeds(value, target, bonus, threshold, minimum) !== rollSucceeds(value, oldTarget, oldBonus, oldThreshold, oldMinimum),
      )
    })
  })
}

export function saveAdjustmentMatters(current: CombatInput, previous: CombatInput) {
  return current.weapons.some((weapon, index) => {
    const before = previous.weapons[index]
    if (!before) return false
    const faced = facedBy(previous.target, before)
    return facedBy(current.target, weapon).groups.some((group, groupIndex) => {
      const old = faced.groups[groupIndex]
      return (
        old &&
        [false, true].some((critical) =>
          [2, 3, 4, 5, 6].some((value) => saveSucceeds(value, critical, group, weapon) !== saveSucceeds(value, critical, old, before)),
        )
      )
    })
  })
}

/** By its own Range at a set distance, else by the Shooting phase's choice. */
export function atHalfRange(weapon: CombatWeapon, options: CombatOptions) {
  if (options.phase !== 'ranged') return false
  if (options.halfRange) return true
  return options.distance !== undefined && weapon.range !== undefined && options.distance * 2 <= weapon.range
}

export const inRange = (weapon: Pick<CombatWeapon, 'range'>, options: CombatOptions) =>
  options.phase !== 'ranged' ||
  options.distance === undefined ||
  options.distance <=
    Math.min(
      weapon.range ?? Infinity,
      options.targetableWithin ?? Infinity,
      options.snapShooting ? (options.snapShootingRange ?? LEGACY_SNAP_SHOOTING.range) : Infinity,
    )

/** By a weapon, or by mortal wounds that come with attacks or apart. */
export const reachesTarget = ({ weapons, mortalWounds = [], options }: CombatInput) =>
  weapons.some((weapon) => inRange(weapon, options)) || mortalWounds.some((ability) => !ability.range || inRange(ability, options))

export const beyondTargeting = (options: Pick<CombatOptions, 'phase' | 'distance' | 'targetableWithin'>) =>
  options.phase === 'ranged' && (options.distance ?? 0) > (options.targetableWithin ?? Infinity)

export function halfRangeMatters(input: CombatInput) {
  return input.weapons.some((weapon) => maximum(weapon.rapidFire) > 0 || maximum(weapon.melta) > 0 || weapon.conversion)
}

/** Probabilities indexed by a count or a total. */
export type Weights = number[]

const MAX_COMBAT_WORK = 2_000_000_000

/**
 * Shared by several calculations: one above `each` is refused as too large in itself, and one above what is `left` is refused and marks
 * the budget `exhausted`; they also leave out the uncapped means.
 */
export type CombatWorkBudget = { each: number; left: number; exhausted?: boolean }

function convolve(left: Weights, right: Weights) {
  const result: Weights = Array.from({ length: left.length + right.length - 1 }, () => 0)
  left.forEach((first, i) => {
    if (first) right.forEach((second, j) => (result[i + j]! += first * second))
  })
  return result
}

function diceWeights(expression: DiceExpression | number): Weights {
  if (typeof expression === 'number') return [...Array.from({ length: expression }, () => 0), 1]
  const face = [0, ...Array.from({ length: expression.sides }, () => 1 / expression.sides)]
  let weights: Weights = [1]
  for (let i = 0; i < expression.dice; i++) weights = convolve(weights, face)
  return [...Array.from({ length: expression.bonus }, () => 0), ...weights]
}

/** Indexed 1–6; `again` names the faces re-rolled once. */
function rerolledFaces(again: (value: number) => boolean) {
  const faces: Weights = Array.from({ length: 7 }, () => 0)
  for (let value = 1; value <= 6; value++) {
    if (again(value)) for (let second = 1; second <= 6; second++) faces[second]! += 1 / 36
    else faces[value]! += 1 / 6
  }
  return faces
}
const singleFaces = rerolledFaces(() => false)

function tally(faces: Weights, kind: (value: number) => number, kinds: number) {
  const totals = Array.from({ length: kinds }, () => 0)
  faces.forEach((weight, value) => {
    if (weight) totals[kind(value)]! += weight
  })
  return totals
}

const sixFace = (kind: (value: number) => number, kinds: number) => tally([0, 0, 0, 0, 0, 0, 1], kind, kinds)

/** A die that failed without having been re-rolled may still take a Command Re-roll. */
const unrerolledFailures = (again: (value: number) => boolean, succeeds: (value: number) => boolean) =>
  [1, 2, 3, 4, 5, 6].filter((value) => !again(value) && !succeeds(value)).length / 6

/** `allocated` is no re-roll: it counts the attacks whose Damage a rule makes 0 before any save, spent as they wound. */
const REROLL_KINDS = ['attacks', 'hit', 'wound', 'save', 'allocated'] as const
type RerollKind = (typeof REROLL_KINDS)[number]

/** The Command Re-roll and those the attacker's rules grant. */
export function singleRerollCounts(options: CombatOptions) {
  const counts: Record<Exclude<RerollKind, 'allocated'> | 'damage', number> = { attacks: 0, hit: 0, wound: 0, save: 0, damage: 0 }
  for (const kind of options.singleRerolls ?? []) counts[kind]++
  if (options.commandReroll && options.commandReroll !== 'damage') counts[options.commandReroll]++
  return counts
}

/**
 * How many attacks the target's rules can change to Damage 0 this phase, each spent on the first attack that allows it: `allocated` on the
 * first to wound, Devastating Wounds included, before its save is rolled; `saved` on the first to fail a save. A defender who has seen the
 * save spends nothing on one that succeeded, so 'saving-throw' gives what 'failed-save' does. An attack that allows no save never reaches
 * either. `saved` holds one entry for each set of groups its uses cover, the smallest first, as a use for fewer models is spent before one
 * for more. A use counted over the whole turn (`turn` names it) has an entry of its own and is spent after those that end with the phase;
 * `turn` lists the ones within `allocated`. `refused` says why the uses cannot be followed.
 */
export function zeroDamageUses({ target: { groups }, weapons }: Pick<CombatInput, 'target' | 'weapons'>): {
  allocated: number
  turn: { use: string; attacks: number }[]
  saved: { attacks: number; groups: number[]; turn?: string }[]
  refused?: string
} {
  // Mortal wounds of their own are no attacks.
  if (!weapons.length) return { allocated: 0, turn: [], saved: [] }
  const uses = new Map<string, { allocated: boolean; attacks: number; perModel: boolean; turn: boolean; groups: number[] }>()
  groups.forEach((group, at) => {
    for (const { use, when, attacks, per, perModel = false } of group.zeroDamage ?? []) {
      const held = uses.get(use)
      if (!held) uses.set(use, { allocated: when === 'allocated', attacks, perModel, turn: per === 'turn', groups: [at] })
      else if (!held.groups.includes(at)) held.groups.push(at)
    }
  })
  let allocated = 0
  let refused: string | undefined
  const turn: { use: string; attacks: number }[] = []
  const saved = new Map<string, { attacks: number; groups: number[]; turn?: string }>()
  for (const [name, use] of uses) {
    if (use.perModel && use.groups.reduce((total, at) => total + groups[at]!.models, 0) > 1) refused = ZERO_DAMAGE_PER_MODEL
    if (use.allocated) {
      if (use.groups.length < groups.length) refused ??= ZERO_DAMAGE_ALLOCATED
      allocated += use.attacks
      if (use.turn) turn.push({ use: name, attacks: use.attacks })
      continue
    }
    const key = use.turn ? name : use.groups.join()
    saved.set(key, {
      attacks: (saved.get(key)?.attacks ?? 0) + use.attacks,
      groups: use.groups,
      ...(use.turn ? { turn: name } : {}),
    })
  }
  return {
    allocated,
    turn,
    saved: [...saved.values()].toSorted(
      (left, right) => left.groups.length - right.groups.length || Number(left.turn !== undefined) - Number(right.turn !== undefined),
    ),
    ...(refused ? { refused } : {}),
  }
}
const ZERO_DAMAGE_PER_MODEL =
  'A rule that changes the Damage of an attack to 0 for each of several models is not calculated, since each model has its own use of it.'
const ZERO_DAMAGE_ALLOCATED =
  'A rule that changes the Damage of an attack to 0 as it is allocated is not calculated when it covers only some of the unit’s models, since which attack reaches them first depends on the saves before it.'

/** The uses counted over the whole turn and how many attacks each can still change, by their `use`. */
type TurnUses = ReadonlyMap<string, number>
/** Wounds lost, told apart by what the phases so far left of `TurnUses`. */
type Carried = { left: TurnUses; state: State }

/** The same attacks at a target that has already spent some of its uses this turn. */
function withTurnUses(input: CombatInput, left: TurnUses): CombatInput {
  if (!left.size) return input
  return {
    ...input,
    target: {
      ...input.target,
      groups: input.target.groups.map(({ zeroDamage, ...group }) => {
        const unspent = zeroDamage?.flatMap((use) => {
          const attacks = left.get(use.use) ?? use.attacks
          return attacks ? [{ ...use, attacks }] : []
        })
        return { ...group, ...(unspent?.length ? { zeroDamage: unspent } : {}) }
      }),
    },
  }
}

/**
 * A state keeps one layer of wounds lost for each number of single damage re-rolls unspent and each number of `saved` uses unspent.
 * `zeroed[layer][group]` is how many layers down an attack that fails its save against that group goes instead of doing damage, or 0
 * where nothing covers it.
 */
type Layers = {
  rerolls: number
  size: number
  zeroed?: readonly (readonly number[])[]
  /** Those left in a layer. */
  turn: (layer: number) => (readonly [use: string, left: number])[]
}
function layerCounts(input: Pick<CombatInput, 'options' | 'target' | 'weapons'>) {
  const rerolls = singleRerollCounts(input.options).damage + 1
  const { saved } = zeroDamageUses(input)
  return { rerolls, saved, size: saved.reduce((size, { attacks }) => size * (attacks + 1), rerolls) }
}
function damageLayers(input: CombatInput): Layers {
  const { rerolls, saved, size } = layerCounts(input)
  if (!saved.length) return { rerolls, size, turn: () => [] }
  let stride = rerolls
  const uses = saved.map(({ attacks, groups, turn }) => {
    const use = { stride, attacks, turn, groups: new Set(groups) }
    stride *= attacks + 1
    return use
  })
  const left = (layer: number, use: (typeof uses)[number]) => Math.floor(layer / use.stride) % (use.attacks + 1)
  const zeroed = Array.from({ length: size }, (_, layer) =>
    input.target.groups.map((_group, at) => uses.find((use) => use.groups.has(at) && left(layer, use))?.stride ?? 0),
  )
  return { rerolls, size, zeroed, turn: (layer) => uses.flatMap((use) => (use.turn === undefined ? [] : [[use.turn, left(layer, use)]])) }
}

/** Numbered so that spending a re-roll only lowers the number; `start` holds them all. */
function rerollSpace(input: Pick<CombatInput, 'options' | 'weapons' | 'target'>) {
  const { options, weapons } = input
  const counts = { ...singleRerollCounts(options), allocated: zeroDamageUses(input).allocated }
  // A roll changed to an unmodified 6 is never held beside a re-roll, so it takes the slot one of its kind would.
  for (const kind of ['hit', 'wound'] as const) if (weapons.some((weapon) => weapon.unmodifiedSix === kind)) counts[kind] = 1
  const strides = {} as Record<RerollKind, number>
  let size = 1
  for (const kind of REROLL_KINDS) {
    strides[kind] = size
    size *= counts[kind] + 1
  }
  return {
    size,
    start: size - 1,
    counts,
    left: (state: number, kind: RerollKind) => Math.floor(state / strides[kind]) % (counts[kind] + 1),
    spend: (state: number, kind: RerollKind) => state - strides[kind],
    /** One pool for each pair of a state it starts in and a state it can end in. */
    pairs: REROLL_KINDS.reduce((total, kind) => (total * (counts[kind] + 1) * (counts[kind] + 2)) / 2, 1),
  }
}
type RerollSpace = ReturnType<typeof rerollSpace>

const SAVE_COMMAND_REROLL_REFUSAL =
  'A re-roll of one save roll is not calculated when failed saves differ in what they need, since which one to re-roll is a choice.'

const logFactorials = [0]
function binomial(count: number, chance: number): Weights {
  if (chance <= 0) return [1, ...Array.from({ length: count }, () => 0)]
  if (chance >= 1) return [...Array.from({ length: count }, () => 0), 1]
  for (let n = logFactorials.length; n <= count; n++) logFactorials.push(logFactorials[n - 1]! + Math.log(n))
  return Array.from({ length: count + 1 }, (_, k) =>
    Math.exp(
      logFactorials[count]! - logFactorials[k]! - logFactorials[count - k]! + k * Math.log(chance) + (count - k) * Math.log(1 - chance),
    ),
  )
}

/** Each wound is lost with `chance`, as Feel No Pain rolls for each point of damage. */
function thinned(wounds: Weights, chance: number) {
  if (chance >= 1) return wounds
  const result: Weights = Array.from({ length: wounds.length }, () => 0)
  wounds.forEach((weight, count) => {
    if (weight) binomial(count, chance).forEach((share, lost) => (result[lost]! += weight * share))
  })
  return result
}

const keptBy = (prevention: number) => (prevention > 6 ? 1 : (prevention - 1) / 6)

/**
 * Allocation order and the no-spill rule make the total wounds lost enough to know the current model, its wounds left and which models
 * are destroyed.
 */
export function allocation(target: CombatInput['target']) {
  const total = targetWounds(target)
  const group = new Int32Array(total + 1).fill(-1)
  const remaining = new Int32Array(total + 1)
  const killed = new Int32Array(total + 1)
  let lost = 0
  let model = 0
  target.groups.forEach((entry, index) => {
    for (let i = 0; i < entry.models; i++, model++)
      for (
        let left = i ? entry.wounds : entry.wounds - (entry.damage ?? 0) - (index === 0 ? (target.damage ?? 0) : 0);
        left > 0;
        left--, lost++
      ) {
        group[lost] = index
        remaining[lost] = left
        killed[lost] = model
      }
  })
  killed[total] = model
  // Wound rolls use the highest Toughness still on the battlefield (05.02.01); earlier groups are destroyed first.
  const toughness = Array.from(group, (index) =>
    index < 0
      ? 0
      : Math.max(
          ...(target.groups.slice(index).some((entry) => entry.bodyguard)
            ? target.groups.slice(index).filter((entry) => entry.bodyguard)
            : target.groups.slice(index)
          ).map((entry) => entry.toughness),
        ),
  )
  return { total, group, remaining, killed, toughness }
}
type Allocation = ReturnType<typeof allocation>
type State = Float64Array

function addInto(target: State, source: State, weight = 1) {
  for (let at = 0; at < target.length; at++) target[at]! += source[at]! * weight
}

/**
 * Wounds one unsaved attack takes, by target group and wounds left on its current model, never more than those left (`within`);
 * `spending` splits them by whether a single damage re-roll is kept or spent.
 */
type Losses = {
  readonly points: readonly (readonly Weights[])[]
  readonly spending?: readonly (readonly (readonly [kept: Weights, spent: Weights])[])[]
  /** How many of a state's layers count single damage re-rolls (`Layers`). */
  readonly rerolls: number
  /** For attacks that failed a save. */
  readonly zeroed?: Layers['zeroed']
}

/** Whatever exceeds the model's `room` wounds is lost with it. */
const within = (points: Weights, room: number): Weights =>
  room < points.length ? [...points.slice(0, room), points.slice(room).reduce((total, chance) => total + chance, 0)] : points

function spread(result: State, at: number, weight: number, points: Weights) {
  for (let wounds = 0; wounds < points.length; wounds++) result[at + wounds]! += weight * points[wounds]!
}

/**
 * A state holds `Layers` of `layout.total + 1` cells. Spending a single damage re-roll moves its share down a layer, and an attack changed
 * to Damage 0 moves its share down as `zeroed` says, wounds unchanged and no re-roll spent on it.
 */
function inflict(state: State, lost: Losses, layout: Allocation, applies?: (at: number) => boolean) {
  const cells = layout.total + 1
  const result = new Float64Array(state.length)
  for (let base = 0; base < state.length; base += cells) {
    const layer = base / cells
    const zeroed = lost.zeroed?.[layer]
    const rerolls = layer % lost.rerolls > 0
    result[base + layout.total] = state[base + layout.total]!
    for (let at = 0; at < layout.total; at++) {
      const weight = state[base + at]!
      if (!weight) continue
      if (applies && !applies(at)) {
        result[base + at]! += weight
        continue
      }
      const room = layout.remaining[at]!
      const group = layout.group[at]!
      if (zeroed?.[group]) {
        result[base - zeroed[group] * cells + at]! += weight
        continue
      }
      if (rerolls && lost.spending) {
        const [kept, spent] = lost.spending[group]![room]!
        spread(result, base + at, weight, kept)
        spread(result, base - cells + at, weight, spent)
      } else spread(result, base + at, weight, lost.points[group]![room]!)
    }
  }
  return result
}

/** Unlike an attack's damage, mortal wounds spill onto the next model. */
function spill(state: State, points: Weights, layout: Allocation, prevention?: readonly number[]) {
  const result = new Float64Array(state.length)
  let current: State = state
  for (let wounds = 0; wounds < points.length; wounds++) {
    addInto(result, current, points[wounds])
    if (wounds === points.length - 1) break
    const next = new Float64Array(state.length)
    for (let at = 0; at <= layout.total; at++) {
      const kept = at === layout.total ? 0 : keptBy(prevention?.[layout.group[at]!] ?? 7)
      next[at]! += current[at]! * (1 - kept)
      next[Math.min(layout.total, at + 1)]! += current[at]! * kept
    }
    current = next
  }
  return result
}

export function combatGroupProtection(target: CombatInput['target'], group: CombatTargetGroup) {
  const feelNoPain = Math.min(
    (group.feelNoPain === undefined ? target.feelNoPain : group.feelNoPain) ?? 7,
    ...(group.feelNoPainSources ?? []).map((source) => source.value),
  )
  return {
    ...target,
    feelNoPain: feelNoPain === 7 ? null : feelNoPain,
    psychicFeelNoPain: group.psychicFeelNoPain === undefined ? target.psychicFeelNoPain : group.psychicFeelNoPain,
    mortalFeelNoPain: group.mortalFeelNoPain === undefined ? target.mortalFeelNoPain : group.mortalFeelNoPain,
    damageReduction: group.damageReduction ?? target.damageReduction,
    damageDivisor: group.damageDivisor ?? target.damageDivisor,
  }
}

/** After Melta, damage reduction and Feel No Pain. */
function lossesByRoll(weapon: CombatWeapon, target: CombatInput['target'], prevention: number, halfRange: boolean) {
  const melta = halfRange ? diceWeights(weapon.melta) : [1]
  return diceWeights(weapon.damage).map((chance, value) => {
    if (!chance) return []
    const base = convolve(diceWeights(value), melta)
    const reduced: Weights = Array.from({ length: base.length }, () => 0)
    base.forEach((weight, total) => {
      const after = total === 0 ? 0 : Math.max(1, Math.ceil(total / (target.damageDivisor ?? 1) - (target.damageReduction ?? 0)))
      reduced[after]! += weight
    })
    return thinned(reduced, keptBy(prevention))
  })
}

function mixed(parts: readonly (readonly [Weights, number])[]) {
  const result: Weights = Array.from({ length: Math.max(...parts.map(([points]) => points.length)) }, () => 0)
  for (const [points, weight] of parts) points.forEach((chance, wounds) => (result[wounds]! += chance * weight))
  return result
}

const expectedWounds = (points: Weights, room: number) =>
  points.reduce((total, chance, wounds) => total + chance * Math.min(wounds, room), 0)

/** A free re-roll of any Damage roll is taken when a fresh roll is expected to take more wounds off that model. */
export function rerollsDamage(
  weapon: CombatWeapon,
  target: CombatInput['target'],
  prevention: number,
  halfRange: boolean,
): (value: number, room: number) => boolean {
  if (weapon.damageReroll === 'ones') return (value) => value === 1
  if (weapon.damageReroll !== 'any') return () => false
  const byRoll = lossesByRoll(weapon, target, prevention, halfRange)
  const fresh = mixed(diceWeights(weapon.damage).map((chance, value) => [byRoll[value]!, chance]))
  return (value, room) => expectedWounds(fresh, room) - expectedWounds(byRoll[value]!, room) > 1e-12
}

function packetLosses(weapon: CombatWeapon, target: CombatInput['target'], prevention: number, halfRange: boolean, wounds: number) {
  const rolled = diceWeights(weapon.damage)
  const byRoll = lossesByRoll(weapon, target, prevention, halfRange)
  const fresh = mixed(rolled.map((chance, value) => [byRoll[value]!, chance]))
  const rerolls = rerollsDamage(weapon, target, prevention, halfRange)
  const byRoom = (room: number) => mixed(rolled.map((chance, value) => [rerolls(value, room) ? fresh : byRoll[value]!, chance]))
  if (weapon.damageReroll === 'any') return Array.from({ length: wounds + 1 }, (_, room) => within(byRoom(room), room))
  const points = byRoom(1)
  return Array.from({ length: wounds + 1 }, (_, room) => within(points, room))
}

/** `packetLosses` split by whether a single damage re-roll is spent, by the same judgement as a free one. */
function packetSpending(weapon: CombatWeapon, target: CombatInput['target'], prevention: number, halfRange: boolean, wounds: number) {
  const rolled = diceWeights(weapon.damage)
  const byRoll = lossesByRoll(weapon, target, prevention, halfRange)
  const fresh = mixed(rolled.map((chance, value) => [byRoll[value]!, chance]))
  const own = rerollsDamage(weapon, target, prevention, halfRange)
  const single = rerollsDamage({ ...weapon, damageReroll: 'any' }, target, prevention, halfRange)
  return Array.from({ length: wounds + 1 }, (_, room) => {
    const spends = (value: number) => !own(value, room) && single(value, room)
    return [
      within(mixed(rolled.map((chance, value) => [own(value, room) ? fresh : byRoll[value]!, spends(value) ? 0 : chance])), room),
      within(mixed(rolled.map((chance, value) => [fresh, spends(value) ? chance : 0])), room),
    ] as const
  })
}

type Polynomial = Map<number, number>
function multiply(left: Polynomial, right: Polynomial) {
  const result: Polynomial = new Map()
  for (const [i, first] of left) for (const [j, second] of right) result.set(i + j, (result.get(i + j) ?? 0) + first * second)
  return result
}
const sum = (...terms: [Polynomial, number][]) => {
  const result: Polynomial = new Map()
  for (const [polynomial, weight] of terms)
    for (const [at, value] of polynomial) if (value * weight) result.set(at, (result.get(at) ?? 0) + value * weight)
  return result
}

/** Torrent hits automatically, so it rolls no critical hit to trigger them. */
const sustainedHits = (weapon: Pick<CombatWeapon, 'torrent' | 'sustained'>) => (weapon.torrent ? 0 : weapon.sustained)

const extraAttacks = (weapon: Pick<CombatWeapon, 'blast' | 'cleave'>, models: number) =>
  (weapon.blast + (weapon.cleave ?? 0)) * roundAttackDice(models / GROUPED_ATTACK_DICE.perModels)

/** A 1 under "ones", any failure under "failed". */
const rerollsDie = (kind: CombatOptions['hitReroll'] | undefined, succeeds: (value: number) => boolean) => (value: number) =>
  (kind === 'ones' && value === 1) || (kind === 'failed' && !succeeds(value))

const attackCountCache = new RecentlyUsed<string, Weights>(1_000)

/** Shared between calls, so callers only read it. */
function attackCounts(weapon: CombatWeapon, models: number, halfRange: boolean) {
  const extra = extraAttacks(weapon, models)
  const rapidFire = halfRange ? weapon.rapidFire : 0
  return remember(attackCountCache, JSON.stringify([weapon.attacks, extra, rapidFire, weapon.count]), () => {
    const each = convolve(convolve(diceWeights(weapon.attacks), diceWeights(extra)), diceWeights(rapidFire))
    let total: Weights = [1]
    for (let carrier = 0; carrier < weapon.count; carrier++) total = convolve(total, each)
    return total
  })
}

function weaponPlan(weapon: CombatWeapon, input: CombatInput, toughness: number, models = targetModels(input.target)) {
  const { target, options } = input
  const halfRange = atHalfRange(weapon, options)
  const { skill, hitBonus, hitMinimum, rerolls: hitRerolls, criticals, woundBonus, wound } = attackRolls(weapon, options, toughness)
  const single = singleRerollCounts(options)
  const six = weapon.unmodifiedSix
  let [miss, hit, criticalHit] = [0, weapon.torrent ? 1 : 0, 0]
  let freshHits = [0, 0, 0]
  let rerolledMisses = 0
  if (!weapon.torrent) {
    const threshold = criticalThreshold(weapon, 'hit')
    const succeeds = (value: number) => rollSucceeds(value, skill, hitBonus, threshold, hitMinimum)
    const rerolls = hitRerolls ? bestReroll(options.hitReroll, weapon.hitReroll) : 'none'
    const again = rerollsDie(rerolls, succeeds)
    const kind = (value: number) =>
      !succeeds(value)
        ? 0
        : criticals &&
            (value >= threshold || (weapon.successfulCriticalHit && value >= weapon.successfulCriticalHit) || weapon.allHitsCritical)
          ? 2
          : 1
    ;[miss, hit, criticalHit] = tally(rerolledFaces(again), kind, 3) as [number, number, number]
    if (single.hit && hitRerolls) {
      freshHits = tally(singleFaces, kind, 3)
      rerolledMisses = unrerolledFailures(again, succeeds)
    } else if (six === 'hit') {
      // Changing a result is not a re-roll, so it also takes a miss that was re-rolled or could not be.
      freshHits = sixFace(kind, 3)
      rerolledMisses = miss
    }
  }
  const woundSucceeds = (value: number) => rollSucceeds(value, wound, woundBonus, weapon.criticalWound, ATTACK_ROLL.failsOn + 1)
  const woundRerolls = weapon.twinLinked ? 'failed' : bestReroll(options.woundReroll, weapon.woundReroll)
  const woundAgain = rerollsDie(woundRerolls, woundSucceeds)
  const woundKind = (value: number) => {
    if (!woundSucceeds(value)) return 0
    const critical = value >= weapon.criticalWound || Boolean(weapon.successfulCriticalWound && value >= weapon.successfulCriticalWound)
    return weapon.devastating && critical ? 1 : 2 + Number(critical)
  }
  const [failed, devastating, ...saves] = tally(rerolledFaces(woundAgain), woundKind, 4) as [number, number, number, number]
  const freshWounds = single.wound ? tally(singleFaces, woundKind, 4) : six === 'wound' ? sixFace(woundKind, 4) : [0, 0, 0, 0]
  const rerolledWoundFailures = single.wound ? unrerolledFailures(woundAgain, woundSucceeds) : six === 'wound' ? failed : 0
  const groups = target.groups
  const saveFaces = (critical: boolean, rolling: CombatTargetGroup) =>
    rerolledFaces(rerollsDie(target.saveReroll, (value) => saveSucceeds(value, critical, rolling, weapon)))
  const sharedSaves = groups.every((group) => group.save === groups[0]!.save && group.invulnerable === groups[0]!.invulnerable)
  const failChance = (critical: boolean) =>
    saveFaces(critical, groups[0]!).reduce(
      (total, weight, value) => total + (value && !saveSucceeds(value, critical, groups[0]!, weapon) ? weight : 0),
      0,
    )
  const criticalSaveDiffers =
    saves[1] > 0 &&
    [1, 2, 3, 4, 5, 6].some((value) =>
      groups.some((group) => saveSucceeds(value, true, group, weapon) !== saveSucceeds(value, false, group, weapon)),
    )
  const separateCritical = !sharedSaves && criticalSaveDiffers
  let saveRerolls: { unrerolled: number; fresh: number }[] = []
  if (single.save) {
    if (!sharedSaves || criticalSaveDiffers) throw new Error(SAVE_COMMAND_REROLL_REFUSAL)
    saveRerolls = [false, true].map((critical) => {
      const succeeds = (value: number) => saveSucceeds(value, critical, groups[0]!, weapon)
      const again = rerollsDie(target.saveReroll, succeeds)
      return { unrerolled: unrerolledFailures(again, succeeds), fresh: unrerolledFailures(() => false, succeeds) }
    })
  }
  const sustained = diceWeights(sustainedHits(weapon))
  const attacks = attackCounts(weapon, models, halfRange)
  const events = (attacks.length - 1) * sustained.length + 1
  const dimensions = [
    ...(devastating ? ['devastating'] : []),
    ...(sharedSaves ? ['failed'] : ['ordinary', ...(separateCritical ? ['critical'] : [])]),
  ]
  const stride = (name: string) => (dimensions.includes(name) ? events ** dimensions.indexOf(name) : 0)
  return {
    halfRange,
    hit,
    miss,
    criticalHit,
    failed,
    devastating,
    saves,
    sharedSaves,
    separateCritical,
    failChances: sharedSaves ? [failChance(false), failChance(true)] : null,
    saveFaces,
    rerolledMisses,
    freshHits,
    rerolledWoundFailures,
    freshWounds,
    saveRerolls,
    sustained,
    attacks,
    events,
    dimensions,
    stride,
  }
}

/** Indexed by the re-rolls unspent before one attack, as `rerollSpace` numbers them, and keyed by those unspent after it. */
type Branches = Map<number, Polynomial>[]

function addBranch(into: Map<number, Polynomial>, state: number, polynomial: Polynomial, weight = 1) {
  if (!weight || !polynomial.size) return
  const existing = into.get(state)
  into.set(state, existing ? sum([existing, 1], [polynomial, weight]) : weight === 1 ? polynomial : sum([polynomial, weight]))
}
const fixed = (space: RerollSpace, polynomial: Polynomial): Branches =>
  Array.from({ length: space.size }, (_, state) => new Map([[state, polynomial]]))
/** A failed roll takes a fresh `retry` while a re-roll of `kind` is left, or stays `failure`. */
const rerollable = (space: RerollSpace, kind: RerollKind, retry: Branches, failure: Branches): Branches =>
  failure.map((stays, state) => (space.left(state, kind) ? retry[space.spend(state, kind)]! : stays))
/** `second` starts with whatever re-rolls `first` left. */
const both = (first: Branches, second: Branches): Branches =>
  first.map((ends) => {
    const result = new Map<number, Polynomial>()
    for (const [middle, left] of ends) for (const [end, right] of second[middle]!) addBranch(result, end, multiply(left, right))
    return result
  })
const either = (...terms: [Branches, number][]): Branches =>
  terms[0]![0].map((_, state) => {
    const result = new Map<number, Polynomial>()
    for (const [branches, weight] of terms) for (const [end, polynomial] of branches[state]!) addBranch(result, end, polynomial, weight)
    return result
  })

/**
 * The joint count of devastating wounds and saves (or failed saves), split by the re-rolls spent; `marks` also counts hits and successful
 * wounds, each at its own stride.
 */
function attackOutcomes(
  weapon: CombatWeapon,
  input: CombatInput,
  plan: ReturnType<typeof weaponPlan>,
  space: RerollSpace,
  marks?: { hit: number; wound: number },
) {
  const { stride, saves } = plan
  const none = new Map([[0, 1]])
  const just = (polynomial: Polynomial) => fixed(space, polynomial)
  const marked = (kind: 'hit' | 'wound', branches: Branches) => (marks ? both(just(new Map([[marks[kind], 1]])), branches) : branches)
  /** An attack that wounded, unless a rule makes its Damage 0 as it is allocated: it then needs no save and does nothing more. */
  const allocated = (resolved: Branches) => rerollable(space, 'allocated', just(none), resolved)
  const save = (critical: boolean): Branches => {
    if (plan.failChances) {
      const chance = plan.failChances[Number(critical)]!
      const failure = new Map([[stride('failed'), 1]])
      const { unrerolled, fresh } = plan.saveRerolls[Number(critical)] ?? { unrerolled: 0, fresh: 0 }
      const retry = new Map([
        [0, 1 - fresh],
        [stride('failed'), fresh],
      ])
      return either(
        [just(none), 1 - chance],
        [just(failure), chance - unrerolled],
        [rerollable(space, 'save', just(retry), just(failure)), unrerolled],
      )
    }
    return just(new Map([[critical && plan.separateCritical ? stride('critical') : stride('ordinary'), 1]]))
  }
  const woundRoll = (shares: readonly number[]) =>
    either(
      [just(none), shares[0]!],
      [marked('wound', allocated(just(new Map([[stride('devastating'), 1]])))), shares[1]!],
      [marked('wound', allocated(save(false))), shares[2]!],
      [marked('wound', allocated(save(true))), shares[3]!],
    )
  const wound = marked(
    'hit',
    either(
      [woundRoll([plan.failed - plan.rerolledWoundFailures, plan.devastating, ...saves]), 1],
      [rerollable(space, 'wound', woundRoll(plan.freshWounds), just(none)), plan.rerolledWoundFailures],
    ),
  )
  const critical = weapon.lethal && input.options.lethal ? marked('hit', marked('wound', allocated(save(false)))) : wound
  let extra = just(new Map())
  let power = just(none)
  plan.sustained.forEach((weight, count) => {
    if (count) power = both(power, wound)
    if (weight) extra = either([extra, 1], [power, weight])
  })
  const hitRoll = ([miss, hit, criticalHit]: readonly number[]) =>
    either([just(none), miss!], [wound, hit!], [both(critical, extra), criticalHit!])
  return either(
    [hitRoll([plan.miss - plan.rerolledMisses, plan.hit, plan.criticalHit]), 1],
    [rerollable(space, 'hit', hitRoll(plan.freshHits), just(none)), plan.rerolledMisses],
  )
}

function attackPool(plan: ReturnType<typeof weaponPlan>, counts: Weights, attack: Branches, start: number) {
  const size = plan.events ** plan.dimensions.length
  const pools = new Map<number, Float64Array>()
  const first = new Float64Array(size)
  first[0] = 1
  let current = new Map<number, Float64Array>([[start, first]])
  let reach = 0
  const furthest = Math.max(0, ...attack.flatMap((ends) => [...ends.values()].flatMap((polynomial) => [...polynomial.keys()])))
  counts.forEach((weight, count) => {
    if (weight)
      for (const [state, values] of current) {
        const into = pools.get(state) ?? new Float64Array(size)
        for (let at = 0; at <= reach; at++) into[at]! += weight * values[at]!
        pools.set(state, into)
      }
    if (count === counts.length - 1) return
    const next = new Map<number, Float64Array>()
    for (const [state, values] of current)
      for (const [end, polynomial] of attack[state]!) {
        const into = next.get(end) ?? new Float64Array(size)
        for (let at = 0; at <= reach; at++) {
          const value = values[at]!
          if (value) for (const [offset, share] of polynomial) into[at + offset]! += value * share
        }
        next.set(end, into)
      }
    current = next
    reach = Math.min(size - 1, reach + furthest)
  })
  return pools
}

/** Split by whether a Command Re-roll replaced the first Attacks roll below its average. */
function rerolledAttackCounts(weapon: CombatWeapon, models: number, halfRange: boolean) {
  const rolled = diceWeights(weapon.attacks)
  const low = rolled.map((weight, total) =>
    weapon.attacks.dice && (total - weapon.attacks.bonus) * 2 < weapon.attacks.sides + 1 ? weight : 0,
  )
  const chance = low.reduce((total, weight) => total + weight, 0)
  const rest = convolve(diceWeights(extraAttacks(weapon, models)), halfRange ? diceWeights(weapon.rapidFire) : [1])
  const each = convolve(rolled, rest)
  const kept = convolve(
    rolled.map((weight, total) => weight - low[total]!),
    rest,
  )
  let unused: Weights = [1]
  let using: Weights = [0]
  for (let carrier = 0; carrier < weapon.count; carrier++) {
    using = added(
      convolve(
        unused,
        each.map((weight) => weight * chance),
      ),
      convolve(using, each),
    )
    unused = convolve(unused, kept)
  }
  return { unused, using }
}

const added = (left: Weights, right: Weights) =>
  Array.from({ length: Math.max(left.length, right.length) }, (_, at) => (left[at] ?? 0) + (right[at] ?? 0))

/** Split by the re-rolls left once the number of attacks is rolled. */
function attackStarts(
  weapon: CombatWeapon,
  plan: ReturnType<typeof weaponPlan>,
  models: number,
  space: RerollSpace,
  start: number,
): (readonly [counts: Weights, from: number])[] {
  if (!space.left(start, 'attacks') || !weapon.attacks.dice) return [[plan.attacks, start]]
  const counts = rerolledAttackCounts(weapon, models, plan.halfRange)
  return [
    [counts.unused, start],
    [counts.using, space.spend(start, 'attacks')],
  ]
}

/** Keyed by the re-rolls each pool leaves. */
function attackPools(
  weapon: CombatWeapon,
  plan: ReturnType<typeof weaponPlan>,
  models: number,
  space: RerollSpace,
  attack: Branches,
  start: number,
) {
  // Keeping the re-roll and spending it on the Attacks roll leave different states, so the two pools never share one.
  return new Map(attackStarts(weapon, plan, models, space, start).flatMap(([counts, from]) => [...attackPool(plan, counts, attack, from)]))
}

/**
 * Each attack counts once for every pool large enough to hold it, since means add however re-rolls link the attacks; `saves` counts
 * failed saves where the target's models share one, else wounds still to be saved (`allocateSaves`).
 */
function poolSteps(
  weapon: CombatWeapon,
  input: CombatInput,
  plan: ReturnType<typeof weaponPlan>,
  models: number,
  space: RerollSpace,
  start: number,
) {
  // No attack scores more hits than this, and none of its later counts exceeds its hits.
  const base = plan.sustained.length + 1
  const counted = { ...plan, stride: (name: string) => (name === 'devastating' ? base ** 3 : base ** 2) }
  const outcomes = attackOutcomes(weapon, input, counted, space, { hit: 1, wound: base }).map((ends) =>
    [...ends].map(([end, polynomial]) => {
      const means = { chance: 0, hits: 0, wounds: 0, saves: 0, devastating: 0 }
      for (const [at, share] of polynomial) {
        means.chance += share
        means.hits += share * (at % base)
        means.wounds += share * (Math.floor(at / base) % base)
        means.saves += share * (Math.floor(at / base ** 2) % base)
        means.devastating += share * Math.floor(at / base ** 3)
      }
      return [end, means] as const
    }),
  )
  const total = { attacks: 0, hits: 0, wounds: 0, saves: 0, devastating: 0 }
  for (const [counts, from] of attackStarts(weapon, plan, models, space, start)) {
    let making = counts.reduce((chance, weight) => chance + weight, 0)
    let held = new Map([[from, 1]])
    for (let made = 0; made < counts.length - 1; made++) {
      making -= counts[made]!
      total.attacks += making
      const next = new Map<number, number>()
      for (const [state, share] of held)
        for (const [end, means] of outcomes[state]!) {
          for (const step of ['hits', 'wounds', 'saves', 'devastating'] as const) total[step] += making * share * means[step]
          next.set(end, (next.get(end) ?? 0) + share * means.chance)
        }
      held = next
    }
  }
  return total
}

const diceShares = new RecentlyUsed<string, Weights>(1_000)

/** Rolls that fail against the same groups, by cell of `layout`; `share` is the chance a die not yet placed rolls one of them. */
type SaveBand = { kind: number; share: number; fails: readonly boolean[] }

/** Dice whose rolls do the same resolve in any order, so neighbouring rolls that fail against the same groups share a band. */
function saveBands(
  kinds: readonly number[],
  weapon: CombatWeapon,
  groups: readonly CombatTargetGroup[],
  layout: Allocation,
  faces: readonly [Weights, Weights],
) {
  const bands: (SaveBand & { weight: number; tail: number; failing: string })[] = []
  for (let value = 1; value <= 6; value++)
    for (const kind of kinds) {
      const failed = groups.map((group) => !saveSucceeds(value, kind === 1, group, weapon))
      const weight = faces[kind]![value]!
      const failing = failed.join()
      const last = bands.at(-1)
      if (last?.kind === kind && last.failing === failing) {
        last.weight += weight
        last.share = last.tail > 0 ? last.weight / last.tail : 1
        continue
      }
      const tail = faces[kind]!.slice(value).reduce((total, chance) => total + chance, 0)
      const fails = Array.from(layout.group, (index) => index >= 0 && failed[index]!)
      bands.push({ kind, weight, tail, failing, share: tail > 0 ? weight / tail : 1, fails })
    }
  // Once nothing left to roll can fail, the dice still held change nothing.
  return bands.slice(0, bands.findLastIndex(({ fails }) => fails.some(Boolean)) + 1)
}

/** The states a pool's saves start from: `state` with each of `weights`, keyed by both counts still to roll. */
type SaveStart = { state: State; weights: ReadonlyMap<number, number> }

/**
 * Saves resolve from the lowest roll to the highest against whichever group is current (05.04), ordinary before critical at each face, so
 * a group change mid-pool uses the right save.
 */
function allocateSaves(
  starts: readonly SaveStart[],
  weapon: CombatWeapon,
  input: CombatInput,
  layout: Allocation,
  faces: readonly [Weights, Weights],
  lost: Losses,
  events: number,
  size: number,
  onFailed?: (mean: number) => void,
) {
  const cells = layout.total + 1
  const kinds = starts.some(({ weights }) => [...weights.keys()].some((key) => key >= events)) ? [0, 1] : [0]
  const bands = saveBands(kinds, weapon, input.target.groups, layout, faces)
  let from = starts
  bands.forEach(({ kind, share, fails }, index) => {
    const failing = fails.some(Boolean) ? (at: number) => fails[at]! : null
    // Every die of the pool is rolled, so one left once the target is destroyed still fails against its last model's save.
    const failsLast = fails[layout.total - 1]!
    const failingShare = (state: State) => {
      let total = 0
      for (let cell = 0; cell < state.length; cell++) {
        const at = cell % cells
        if (at === layout.total ? failsLast : fails[at]) total += state[cell]!
      }
      return total
    }
    const stride = kind ? events : 1
    // No later roll asks how many dice are left once the last band that can fail is placed.
    const last = index === bands.length - 1
    const next = new Map<number, State>()
    /** By how many dice land in this band, for starts whose states are not multiples of one another. */
    const waiting: State[] = []
    const merging = last && from.length > 1
    for (const { state, weights } of from) {
      const held = [...weights].map(([key, weight]) => {
        const count = kind ? Math.floor(key / events) : key % events
        return { key, weight, count, placed: remember(diceShares, `${count}:${share}`, () => binomial(count, share)), further: 1 }
      })
      const most = Math.max(0, ...held.map(({ count }) => count))
      let current = state
      for (let taken = 0; taken <= most; taken++) {
        let ending = 0
        let further = 0
        for (const dice of held) {
          if (taken > dice.count) continue
          const weight = dice.weight * dice.placed[taken]!
          dice.further -= dice.placed[taken]!
          if (taken < dice.count) further += dice.weight * dice.further
          if (last) ending += weight
          else if (weight) addInto(stateAt(next, dice.key - taken * stride, size), current, weight)
        }
        if (merging) {
          if (ending) addInto((waiting[taken] ??= new Float64Array(size)), current, ending)
          continue
        }
        if (ending) addInto(stateAt(next, 0, size), current, ending)
        if (!failing || taken === most) continue
        onFailed?.(further * failingShare(current))
        current = inflict(current, lost, layout, failing)
      }
    }
    if (merging) {
      let current = new Float64Array(size)
      for (let taken = waiting.length - 1; taken >= 0; taken--) {
        const placed = waiting[taken]
        if (placed) addInto(current, placed)
        if (!taken) break
        onFailed?.(failingShare(current))
        current = inflict(current, lost, layout, failing!)
      }
      next.set(0, current)
    }
    from = [...next].map(([key, state]) => ({ state, weights: new Map([[key, 1]]) }))
  })
  const result = new Float64Array(size)
  for (const { state, weights } of from) for (const weight of weights.values()) addInto(result, state, weight)
  return result
}

function stateAt(states: Map<number, State>, key: number, size: number) {
  return remember(states, key, () => new Float64Array(size))
}

/** What an unsaved attack takes off each group's models, `mortal` where it wounds devastatingly. */
function weaponLosses(weapon: CombatWeapon, { target }: CombatInput, halfRange: boolean, spending: boolean, mortal: boolean) {
  const packets = target.groups.map((group) => {
    const protection = combatGroupProtection(target, group)
    const prevention = Math.min(
      protection.feelNoPain ?? 7,
      weapon.psychic ? (protection.psychicFeelNoPain ?? 7) : 7,
      mortal ? (protection.mortalFeelNoPain ?? 7) : 7,
    )
    return [protection, prevention, group.wounds] as const
  })
  return {
    points: packets.map((packet) => packetLosses(weapon, packet[0], packet[1], halfRange, packet[2])),
    ...(spending ? { spending: packets.map((packet) => packetSpending(weapon, packet[0], packet[1], halfRange, packet[2])) } : {}),
  }
}

/** Everything of a weapon's attacks that no state of the target changes, `pools` by the re-rolls they start with. */
function weaponAttacks(weapon: CombatWeapon, input: CombatInput, toughness: number, models: number, space: RerollSpace, rerolls: number) {
  const plan = weaponPlan(weapon, input, toughness, models)
  const attack = attackOutcomes(weapon, input, plan, space)
  const pools = new Map<number, ReturnType<typeof attackPools>>()
  const losses = (mortal: boolean) => weaponLosses(weapon, input, plan.halfRange, rerolls > 1, mortal)
  return {
    plan,
    ordinary: losses(false),
    devastating: plan.devastating ? losses(true) : undefined,
    poolsFrom: (start: number) => remember(pools, start, () => attackPools(weapon, plan, models, space, attack, start)),
  }
}
type WeaponAttacks = ReturnType<typeof weaponAttacks>

function resolvePool(
  state: State,
  weapon: CombatWeapon,
  input: CombatInput,
  layout: Allocation,
  { plan, ordinary, devastating }: WeaponAttacks,
  pool: Float64Array,
  layers: Layers,
  onFailed?: (mean: number) => void,
) {
  const { target } = input
  const cells = layout.total + 1
  const ordinaryLost: Losses = { ...ordinary, rerolls: layers.rerolls, zeroed: layers.zeroed }
  const devastatingStride = plan.stride('devastating')
  const saveStride = devastatingStride ? plan.events : 1
  const saveCells = pool.length / (devastatingStride ? plan.events : 1)
  // Devastating wounds are inflicted while the pool is rolled, before any save.
  const afterDevastating: State[] = []
  let devastated = state
  for (let count = 0; count < (devastatingStride ? plan.events : 1); count++) {
    let present = false
    for (let cell = 0; cell < saveCells && !present; cell++) present = pool[count * devastatingStride + cell * saveStride]! > 0
    if (!present && count) break
    afterDevastating.push(present ? devastated : new Float64Array(0))
    // Devastating Wounds allow no save, so no rule that waits for one covers them.
    if (devastating) devastated = inflict(devastated, { ...devastating, rerolls: layers.rerolls }, layout)
  }
  if (plan.failChances) {
    let result = new Float64Array(state.length)
    for (let failed = plan.events - 1; failed >= 0; failed--) {
      result = failed === plan.events - 1 ? result : inflict(result, ordinaryLost, layout)
      // Every devastating count leads into the same saves, so their starting states combine first.
      afterDevastating.forEach((before, count) => {
        const weight = pool[count * devastatingStride + failed * saveStride]!
        if (weight && before.length) addInto(result, before, weight)
      })
    }
    return result
  }
  const result = new Float64Array(state.length)
  // Re-rolls happen while the pool's saves are rolled, so they judge the group current then.
  const rolls = target.saveReroll && target.saveReroll !== 'none' ? target.groups.map((_, index) => index) : [0]
  for (const rolling of rolls) {
    // Devastating wounds can already have destroyed the target; its last group's re-rolls then stand for the dice left.
    const currentGroup = (at: number) => (layout.group[at]! < 0 ? target.groups.length - 1 : layout.group[at]!)
    const starts = afterDevastating.flatMap((before, count): SaveStart[] => {
      const part = rolls.length > 1 ? before.map((weight, at) => (currentGroup(at % cells) === rolling ? weight : 0)) : before
      if (!part.some((weight) => weight > 0)) return []
      const weights = new Map<number, number>()
      for (let cell = 0; cell < saveCells; cell++) {
        const weight = pool[count * devastatingStride + cell * saveStride]!
        if (weight) weights.set(cell, weight)
      }
      return [{ state: part, weights }]
    })
    const group = target.groups[rolling]!
    const faces = [plan.saveFaces(false, group), plan.saveFaces(plan.separateCritical, group)] as const
    addInto(result, allocateSaves(starts, weapon, input, layout, faces, ordinaryLost, plan.events, state.length, onFailed))
  }
  return result
}

const mostMortalWounds = (ability: NonNullable<CombatInput['mortalWounds']>[number]) =>
  Math.min(ability.limit ?? Infinity, ability.rolls * Math.max(...ability.outcomes.map((outcome) => maximum(outcome.damage))))

function workOf(input: CombatInput, layout: Allocation) {
  const toughnesses = new Set(layout.toughness).size
  const { size: layers } = layerCounts(input)
  const mortalWork = (input.mortalWounds ?? []).reduce(
    (total, ability) =>
      total + ability.rolls * (layout.total + 1) * (Math.max(...ability.outcomes.map((outcome) => maximum(outcome.damage))) + 1),
    0,
  )
  return input.weapons.reduce((total, weapon) => {
    const plan = weaponPlan(weapon, { ...input, target: facedBy(input.target, weapon) }, layout.toughness[0] ?? 0)
    const size = plan.events ** plan.dimensions.length
    const states = (layout.total + 1) * (maximum(weapon.damage) + maximum(weapon.melta) + 1)
    const saveCells = size / (plan.devastating ? plan.events : 1)
    const build = plan.attacks.length * size * (plan.sustained.length + 1)
    const combine = (plan.devastating ? plan.events : 1) * (states + saveCells * (layout.total + 1))
    const saving = plan.failChances ? plan.events * states : (plan.separateCritical ? 12 : 6) * saveCells * plan.events * states
    return (
      total +
      rerollSpace(input).pairs *
        layers *
        toughnesses *
        (build + combine + saving * (input.target.saveReroll ? input.target.groups.length : 1))
    )
  }, mortalWork)
}

/**
 * Whether a unit sharing its Feel No Pain can fall while a model it protects still stands; one allocated last, as a Character leading the
 * unit, protects the rest for as long as they stand.
 */
const protects = (owner: CombatTargetGroup, source: { unit: string; actor?: number }) =>
  source.actor === undefined ? owner.unit === source.unit : owner.actor === source.actor

const sharedProtectionEnds = (groups: CombatInput['target']['groups']) =>
  groups.some((group, at) => group.feelNoPainSources?.some((source) => groups.findLastIndex((owner) => protects(owner, source)) < at))

function checkedCombat(scenario: CombatInput) {
  const parsed = combatSchema.parse(scenario)
  const input = {
    ...parsed,
    weapons: parsed.weapons.filter((weapon) => inRange(weapon, parsed.options)),
    // Only those that come with attacks have a range to miss by.
    ...(parsed.mortalWounds
      ? { mortalWounds: parsed.mortalWounds.filter((ability) => !ability.range || inRange(ability, parsed.options)) }
      : {}),
  }
  if (
    input.target.groups.some((group) =>
      group.feelNoPainSources?.some((source) => !input.target.groups.some((owner) => protects(owner, source))),
    )
  )
    throw new Error('The source of a shared Feel No Pain ability is missing from the target.')
  // Mortal wounds that come with attacks are worked out only where the shared roll holds throughout.
  if (
    input.target.groups.some((group) => group.feelNoPainSources?.length) &&
    input.mortalWounds?.some((ability) => !ability.withAttacks || sharedProtectionEnds(input.target.groups))
  )
    throw new Error('Shared Feel No Pain source changes during separate mortal-wound abilities are not yet supported.')
  if (input.target.groups.some((group, index) => (group.damage ?? 0) + (index === 0 ? (input.target.damage ?? 0) : 0) >= group.wounds))
    throw new Error('The wounded model must have at least one wound remaining.')
  const { refused } = zeroDamageUses(input)
  if (refused) throw new Error(refused)
  // A save is the defender's roll, which no change to an unmodified 6 competes for.
  const attackRerolls = [...(input.options.singleRerolls ?? []), input.options.commandReroll].filter((kind) => kind && kind !== 'save')
  if (attackRerolls.length && input.weapons.some((weapon) => weapon.unmodifiedSix))
    throw new Error(
      'A re-roll and a roll changed to an unmodified 6 in the same phase are not calculated together, since which roll each takes is a choice.',
    )
  if (input.options.commandReroll === 'damage')
    throw new Error(
      'A Command Re-roll on a damage roll is not calculated, since which damage roll is worth re-rolling depends on how damage is allocated. Spend it on a Hit or Wound roll instead.',
    )
  if (input.options.commandReroll === 'attacks' && input.weapons.some((weapon) => weapon.attacks.dice > 1))
    throw new Error(
      'A Command Re-roll on an Attacks roll of several dice is not calculated, since the rules leave open whether it re-rolls one die or the whole roll.',
    )
  return input
}

/** Each state holds one or more layers of `cells`. */
const meanLost = (states: Iterable<State>, cells: number) => {
  let total = 0
  for (const state of states) for (let index = 0; index < state.length; index++) total += state[index]! * (index % cells)
  return total
}

/**
 * For a caller trying many attacks that share weapons or begin alike: `states` holds the target's after each of a first phase's weapons,
 * keyed by everything resolved up to it, and `attacks` what each weapon does whatever the target's state.
 */
export type CombatOpenings = { states: RecentlyUsed<string, Map<number, State>>; attacks: RecentlyUsed<string, WeaponAttacks> }
export const combatOpenings = (): CombatOpenings => ({ states: new RecentlyUsed(2_000), attacks: new RecentlyUsed(500) })
/** A weapon whose pools hold more cells than this is worked out again rather than kept. */
const MAX_KEPT_POOL = 5_000

function resolveCombat(
  input: CombatInput,
  layout: Allocation,
  initial: State,
  models: number,
  breakdown?: { weapons: CombatWeaponSteps[]; mortalWounds: number },
  openings?: CombatOpenings,
): Carried[] {
  const { target } = input
  let state = initial
  const mortals = (timing: 'before' | 'after') => {
    const standing = breakdown && meanLost([state], layout.total + 1)
    inflictMortals(timing)
    if (breakdown) breakdown.mortalWounds += meanLost([state], layout.total + 1) - standing!
  }
  const inflictMortals = (timing: 'before' | 'after') => {
    for (const ability of input.mortalWounds ?? []) {
      if (ability.timing !== timing) continue
      const prevention = target.groups.map((group) => {
        const protection = combatGroupProtection(target, group)
        return Math.min(
          protection.feelNoPain ?? 7,
          protection.mortalFeelNoPain ?? 7,
          ability.psychic ? (protection.psychicFeelNoPain ?? 7) : 7,
        )
      })
      const attempt: Weights = [0]
      for (let value = 1; value <= 6; value++) {
        const outcome = ability.outcomes.find((candidate) => value >= candidate.min && value <= candidate.max)
        const points = outcome ? diceWeights(outcome.damage) : [1]
        points.forEach((weight, wounds) => (attempt[wounds] = (attempt[wounds] ?? 0) + weight / 6))
      }
      if (ability.limit === undefined) {
        for (let i = 0; i < ability.rolls; i++) state = spill(state, attempt, layout, prevention)
        continue
      }
      // Mortal wounds spill one at a time, so spilling the capped total of every roll at once resolves the same.
      let total: Weights = [1]
      for (let i = 0; i < ability.rolls; i++) total = convolve(total, attempt)
      // Padding rolls that cannot reach the cap would leave holes `spill` reads as certain.
      const capped =
        total.length > ability.limit + 1
          ? [...total.slice(0, ability.limit), total.slice(ability.limit).reduce((left, weight) => left + weight, 0)]
          : total
      state = spill(state, capped, layout, prevention)
    }
  }
  mortals('before')
  // Weapons resolve in order, so each single-die re-roll goes to the first that can use it.
  const space = rerollSpace(input)
  const cells = layout.total + 1
  const layers = damageLayers(input)
  const layered = new Float64Array(cells * layers.size)
  layered.set(state, layered.length - cells)
  let held = new Map<number, State>([[space.start, layered]])
  const byToughness = (from: State) => {
    const parts = new Map<number, State>()
    for (let index = 0; index < from.length; index++) {
      const weight = from[index]!
      const at = index % cells
      if (!weight || at === layout.total) continue
      const part = parts.get(layout.toughness[at]!) ?? new Float64Array(from.length)
      part[index] = weight
      parts.set(layout.toughness[at]!, part)
    }
    return parts
  }
  // A breakdown counts its steps as each weapon resolves, so it is never resumed.
  const resumed = breakdown ? undefined : openings?.states
  // The re-rolls still unspent number the states, and a weapon yet to resolve can add one (`unmodifiedSix`).
  const setting = openings ? JSON.stringify([models, space.counts, { ...input, weapons: [] }]) : ''
  let opening = setting
  for (const weapon of input.weapons) {
    const described = openings ? JSON.stringify(weapon) : ''
    if (resumed) {
      opening += described
      const reached = resumed.get(opening)
      if (reached) {
        held = reached
        continue
      }
    }
    const faced = { ...input, target: facedBy(target, weapon) }
    const next = new Map<number, State>()
    const into = (end: number) => {
      const existing = next.get(end)
      if (existing) return existing
      const created = new Float64Array(layered.length)
      next.set(end, created)
      return created
    }
    const steps: CombatWeaponSteps | undefined = breakdown && { attacks: 0, hits: 0, wounds: 0, unsaved: 0, damage: 0 }
    const parts = new Map<number, Map<number, State>>()
    for (const [start, from] of held) {
      for (let wiped = layout.total; wiped < from.length; wiped += cells) into(start)[wiped]! += from[wiped]!
      parts.set(start, byToughness(from))
    }
    for (const toughness of new Set([...parts.values()].flatMap((part) => [...part.keys()]))) {
      const attacking = `${toughness}${setting}${described}`
      const attacks = openings?.attacks.get(attacking) ?? weaponAttacks(weapon, faced, toughness, models, space, layers.rerolls)
      const { plan } = attacks
      if (plan.events ** plan.dimensions.length <= MAX_KEPT_POOL) openings?.attacks.set(attacking, attacks)
      for (const [start, part] of parts) {
        const before = part.get(toughness)
        if (!before) continue
        const onFailed = steps && ((mean: number) => (steps.unsaved += mean))
        for (const [end, pool] of attacks.poolsFrom(start))
          addInto(into(end), resolvePool(before, weapon, faced, layout, attacks, pool, layers, onFailed))
        if (!steps) continue
        const standing = before.reduce((total, weight) => total + weight, 0)
        const means = poolSteps(weapon, faced, plan, models, space, start)
        steps.attacks += standing * means.attacks
        steps.hits += standing * means.hits
        steps.wounds += standing * means.wounds
        steps.unsaved += standing * (means.devastating + (plan.failChances ? means.saves : 0))
      }
    }
    if (steps) {
      steps.damage = meanLost(next.values(), cells) - meanLost(held.values(), cells)
      breakdown!.weapons.push(steps)
    }
    held = next
    resumed?.set(opening, held)
  }
  const { turn } = zeroDamageUses(input)
  /** Those that end with the phase are spent first, so the turn's go once fewer are left than they hold, each as listed. */
  const allocatedLeft = (end: number) => {
    let spent = turn.reduce((total, { attacks }) => total + attacks, 0) - space.left(end, 'allocated')
    return turn.map(({ use, attacks }) => {
      const used = Math.min(Math.max(spent, 0), attacks)
      spent -= used
      return [use, attacks - used] as const
    })
  }
  const ends = new Map<string, Carried>()
  for (const [end, part] of held)
    for (let layer = 0; layer < layers.size; layer++) {
      const left = [...allocatedLeft(end), ...layers.turn(layer)]
      addCarried(ends, new Map(left), part.subarray(layer * cells, (layer + 1) * cells))
    }
  return [...ends.values()].map(({ left, state: reached }) => {
    state = reached
    mortals('after')
    return { left, state }
  })
}

function addCarried(into: Map<string, Carried>, left: TurnUses, state: State) {
  // One no roll leads to would be worked out again in the next phase for nothing.
  if (left.size && !state.some(Boolean)) return
  const key = JSON.stringify([...left])
  const held = into.get(key) ?? { left, state: new Float64Array(state.length) }
  addInto(held.state, state)
  into.set(key, held)
}

function combatResult(state: State, layout: Allocation, target: CombatInput['target']): CombatResult {
  const damage = Array.from(state)
  const kills = Array.from({ length: targetModels(target) + 1 }, () => 0)
  damage.forEach((weight, lost) => (kills[layout.killed[lost]!]! += weight))
  return {
    kills,
    damage,
    meanKills: kills.reduce((total, weight, count) => total + weight * count, 0),
    meanDamage: damage.reduce((total, weight, lost) => total + weight * lost, 0),
    wipe: damage[layout.total]!,
  }
}

/** Each attack, Sustained Hit and mortal wound destroys at most one model. */
function mostKills(input: CombatInput, models: number) {
  const attacks = input.weapons.reduce((total, weapon) => {
    const each =
      maximum(weapon.attacks) + extraAttacks(weapon, models) + (atHalfRange(weapon, input.options) ? maximum(weapon.rapidFire) : 0)
    return total + weapon.count * each * (1 + maximum(sustainedHits(weapon)))
  }, 0)
  const mortals = (input.mortalWounds ?? []).reduce((total, ability) => total + mostMortalWounds(ability), 0)
  return attacks + mortals
}

function uncappedMeans(inputs: readonly CombatInput[], capped: CombatResult, maxWork: number, openings?: CombatOpenings) {
  if (inputs.some((input) => input.target.groups.length !== 1)) return undefined
  const models = targetModels(inputs[0]!.target)
  const reach = inputs.reduce((total, input) => total + mostKills(input, models), 0)
  if (reach <= models) return { uncappedKills: capped.meanKills, uncappedDamage: capped.meanDamage }
  // Nothing says whether a lone model's change of an attack's Damage to 0 is its own or its unit's, and the models imagined beside it would
  // each have one of their own in the first case.
  const zeroes = (input: CombatInput) => {
    const { allocated, saved } = zeroDamageUses(input)
    return allocated > 0 || saved.length > 0
  }
  if (models === 1 && inputs.some(zeroes)) return undefined
  const extended = Math.min(MAX_COMBAT_MODELS, reach)
  const inflated = inputs.map((input) => ({
    ...input,
    target: { ...input.target, groups: [{ ...input.target.groups[0]!, models: extended }] },
  }))
  let result: CombatResult
  try {
    result = combatResult(...resolveSequence(inflated, maxWork, models, [], undefined, undefined, openings), inflated[0]!.target)
  } catch {
    return undefined
  }
  // Wiping the extended target hides any further damage, so the means are kept only while that cannot change their second decimal.
  return result.wipe * (reach - extended) * inputs[0]!.target.groups[0]!.wounds < 0.005
    ? { uncappedKills: result.meanKills, uncappedDamage: result.meanDamage }
    : undefined
}

/** The phase's attacks once the named units of an attached target are destroyed, which ends the abilities they shared (19.04). */
export type CombatAfterLosses = { units: string[]; input: CombatInput }

const sameStart = (left: CombatInput['target'], right: CombatInput['target']) =>
  (left.damage ?? 0) === (right.damage ?? 0) &&
  left.groups.length === right.groups.length &&
  left.groups.every(
    (group, index) =>
      group.models === right.groups[index]!.models &&
      group.unit === right.groups[index]!.unit &&
      group.wounds === right.groups[index]!.wounds &&
      (group.damage ?? 0) === (right.groups[index]!.damage ?? 0),
  )

/**
 * `afterLosses[phase]` holds that phase's attacks for each set of units an earlier phase can destroy first; losses no entry names leave
 * the phase unchanged.
 */
export function calculateCombatSequence(
  scenarios: readonly CombatInput[],
  maxWork: number | CombatWorkBudget = MAX_COMBAT_WORK,
  afterLosses: readonly (readonly CombatAfterLosses[] | undefined)[] = [],
  {
    uncapped = true,
    breakdown = false,
    openings,
  }: {
    uncapped?: boolean
    breakdown?: boolean
    openings?: CombatOpenings
  } = {},
): CombatResult {
  const { inputs, variants } = sequenceInputs(scenarios, afterLosses)
  const target = inputs[0]!.target
  const differs = [...inputs, ...variants.flatMap((phase) => phase?.map(({ input }) => input) ?? [])].some(
    (input) => !sameStart(input.target, target),
  )
  if (differs) throw new Error(SAME_START)
  // One phase starts at a single state, so its weapons are its input's.
  const steps = breakdown && inputs.length === 1 ? { weapons: [], mortalWounds: 0 } : undefined
  const result = combatResult(...resolveSequence(inputs, maxWork, targetModels(target), variants, undefined, steps, openings), target)
  if (steps) result.breakdown = placedBreakdown(steps, scenarios[0]!)
  // The uncapped means resolve the sequence again against a larger target, which a caller ranking outcomes can skip.
  return uncapped && typeof maxWork === 'number' ? { ...result, ...uncappedMeans(inputs, result, maxWork, openings) } : result
}

/** Weapons out of range make no attacks and are left out. */
function placedBreakdown(steps: { weapons: CombatWeaponSteps[]; mortalWounds: number }, scenario: CombatInput): CombatBreakdown {
  const reaching = scenario.weapons.flatMap((weapon, index) => (inRange(weapon, scenario.options) ? [index] : []))
  return { ...steps, weapons: steps.weapons.map((weapon, at) => ({ weapon: reaching[at]!, ...weapon })) }
}

const SAME_START = 'Every phase must attack the same target with the same starting wounds.'
const TOO_LARGE = 'This attack is too large to simulate. Select fewer weapons or models.'

function sequenceInputs(scenarios: readonly CombatInput[], afterLosses: readonly (readonly CombatAfterLosses[] | undefined)[]) {
  if (!scenarios.length) throw new Error('Select an attack to simulate.')
  const inputs = scenarios.map(checkedCombat)
  const survivors = (input: CombatInput, units: readonly string[]) =>
    JSON.stringify({ ...input, target: { ...input.target, groups: input.target.groups.filter((group) => !units.includes(group.unit!)) } })
  // Losses that change nothing for the survivors cost a second calculation for nothing.
  const variants = afterLosses.map((phase, index) =>
    phase?.flatMap(({ units, input }) => {
      const checked = checkedCombat(input)
      return inputs[index] && survivors(checked, units) === survivors(inputs[index], units) ? [] : [{ units, input: checked }]
    }),
  )
  return { inputs, variants }
}

/** Each result covers the sequence up to its phase; a phase that cannot be resolved is named in `failed` and ends it there. */
export function calculateCombatSteps(
  scenarios: readonly CombatInput[],
  maxWork: number | CombatWorkBudget = MAX_COMBAT_WORK,
  afterLosses: readonly (readonly CombatAfterLosses[] | undefined)[] = [],
): { results: CombatResult[]; failed?: { phase: number; error: string } } {
  const results: CombatResult[] = []
  const message = (error: unknown) => (error instanceof Error ? error.message : 'The simulation failed.')
  // Each phase is checked alone first, so a refusal names the phase at fault, and the phases before it still resolve.
  let failed: { phase: number; error: string } | undefined
  for (const [phase, scenario] of scenarios.entries()) {
    try {
      sequenceInputs([scenario], [afterLosses[phase]])
    } catch (error) {
      failed = { phase, error: message(error) }
      break
    }
  }
  const valid = failed?.phase ?? scenarios.length
  if (!valid) return { results, failed }
  const checked = sequenceInputs(scenarios.slice(0, valid), afterLosses.slice(0, valid))
  const target = checked.inputs[0]!.target
  const differs = checked.inputs.findIndex(
    (input, phase) =>
      !sameStart(input.target, target) || checked.variants[phase]?.some((variant) => !sameStart(variant.input.target, target)),
  )
  if (differs >= 0) failed = { phase: differs, error: SAME_START }
  const end = failed?.phase ?? scenarios.length
  if (!end) return { results, failed }
  try {
    resolveSequence(checked.inputs.slice(0, end), maxWork, targetModels(target), checked.variants.slice(0, end), (state, layout) =>
      results.push(combatResult(state, layout, target)),
    )
  } catch (error) {
    return { results, failed: { phase: results.length, error: message(error) } }
  }
  return failed ? { results, failed } : { results }
}

/**
 * `attackModels` is the target size Blast and Cleave count, before this sequence's losses; `resolved` is told the state after each phase.
 */
function resolveSequence(
  inputs: readonly CombatInput[],
  maxWork: number | CombatWorkBudget,
  attackModels: number,
  afterLosses: readonly (readonly CombatAfterLosses[] | undefined)[] = [],
  resolved?: (state: State, layout: Allocation) => void,
  breakdown?: Parameters<typeof resolveCombat>[4],
  openings?: CombatOpenings,
) {
  const layout = allocation(inputs[0]!.target)
  let state: State = new Float64Array(layout.total + 1)
  state[0] = 1
  // A phase after one that spent some of the turn's changes to Damage 0 has only the rest of them, so each count left is worked out apart.
  let carried: Carried[] = [{ left: new Map(), state }]
  const budget: CombatWorkBudget = typeof maxWork === 'number' ? { each: maxWork, left: maxWork } : maxWork
  let work = 0
  for (const [phase, base] of inputs.entries()) {
    const variants = afterLosses[phase] ?? []
    const named = [...new Set(variants.flatMap(({ units }) => units))]
    const byModels = new Map<string, { models: number; input: CombatInput; left: TurnUses; state: State }>()
    for (const [entry, { left, state: from }] of carried.entries())
      for (let at = 0; at < layout.total; at++) {
        if (!from[at]) continue
        const standing = (unit: string) => base.target.groups.some((group, index) => group.unit === unit && index >= layout.group[at]!)
        // An ability a destroyed unit shared lasts until the attacks that destroyed it resolve, so it ends between phases.
        const lost = named.filter((unit) => !standing(unit))
        const variant = variants.findIndex(({ units }) => sameSet(lost, units))
        const input = withTurnUses(variant < 0 ? base : variants[variant]!.input, left)
        const varies = input.weapons.some((weapon) => weapon.blast || weapon.cleave)
        const models = Math.max(0, attackModels - (varies ? layout.killed[at]! : 0))
        const sources = input.target.groups.flatMap((group) => group.feelNoPainSources ?? [])
        const sourceKey = (source: (typeof sources)[number]) => source.actor ?? source.unit
        const alive = new Set(
          sources
            .filter((source) => base.target.groups.some((group, index) => index >= layout.group[at]! && protects(group, source)))
            .map(sourceKey),
        )
        const key = JSON.stringify([entry, variant, models, [...alive]])
        const part = byModels.get(key) ?? {
          models,
          left,
          input: sources.length
            ? {
                ...input,
                target: {
                  ...input.target,
                  groups: input.target.groups.map((group) => {
                    const feelNoPain = Math.min(
                      (group.feelNoPain === undefined ? input.target.feelNoPain : group.feelNoPain) ?? 7,
                      ...(group.feelNoPainSources ?? []).filter((source) => alive.has(sourceKey(source))).map((source) => source.value),
                    )
                    return { ...group, feelNoPain: feelNoPain === 7 ? null : feelNoPain, feelNoPainSources: [] }
                  }),
                },
              }
            : input,
          state: new Float64Array(from.length),
        }
        part.state[at] = from[at]!
        byModels.set(key, part)
      }
    // A variant can change a group's defences, so each part needs the layout of its own target.
    const parts = [...byModels.values()].map((part) => ({ ...part, layout: allocation(part.input.target) }))
    const cost = parts.reduce((total, part) => total + workOf(part.input, part.layout), 0)
    work += cost
    if (work > budget.each) throw new Error(TOO_LARGE)
    // Refused before it is spent, so what is left can still go to a smaller calculation.
    if (cost > budget.left) {
      budget.exhausted = true
      throw new Error(TOO_LARGE)
    }
    budget.left -= cost
    const next = new Map<string, Carried>()
    for (const { state: from } of carried) {
      const destroyed = new Float64Array(from.length)
      destroyed[layout.total] = from[layout.total]!
      addCarried(next, new Map(), destroyed)
    }
    // The first phase always meets the target untouched, so its weapons alone say where they leave it.
    for (const part of parts)
      for (const end of resolveCombat(part.input, part.layout, part.state, part.models, breakdown, phase === 0 ? openings : undefined))
        addCarried(next, new Map([...part.left, ...end.left]), end.state)
    carried = [...next.values()]
    state = new Float64Array(layout.total + 1)
    for (const end of carried) addInto(state, end.state)
    resolved?.(state, layout)
  }
  return [state, layout] as const
}

export function calculateCombat(
  scenario: CombatInput,
  maxWork?: number | CombatWorkBudget,
  options: { breakdown?: boolean; openings?: CombatOpenings } = {},
): CombatResult {
  return calculateCombatSequence([scenario], maxWork, [], options)
}
