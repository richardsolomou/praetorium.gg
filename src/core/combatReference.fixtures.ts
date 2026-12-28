import {
  attackRolls,
  bestReroll,
  combatSchema,
  combatGroupProtection,
  facedBy,
  rerollsDamage,
  rollSucceeds,
  saveSucceeds,
  singleRerollCounts,
  targetModels,
  targetWounds,
  type CombatInput,
  type CombatOptions,
  type DiceExpression,
} from './combat'
import { seededRandom } from './seededRandom'

/**
 * One attack sequence rolled die by die, the way players resolve it at the table.
 *
 * `calculateCombat` derives exact probabilities instead. Tests pin each rule here with scripted
 * rolls and require the exact distributions to match this sequence's sampled ones.
 */

const d6 = (random: () => number) => Math.floor(random() * 6) + 1

function roll(expression: DiceExpression | number, random: () => number) {
  if (typeof expression === 'number') return expression
  let result = expression.bonus
  for (let i = 0; i < expression.dice; i++) result += Math.floor(random() * expression.sides) + 1
  return result
}

/** `single` re-rolls a failure no other rule re-rolled, and reports whether it did. */
function check(
  target: number,
  bonus: number,
  critical: number,
  rerolls: CombatOptions['hitReroll'],
  random: () => number,
  minimum = 2,
  single = false,
) {
  const succeeds = (value: number) => rollSucceeds(value, target, bonus, critical, minimum)
  let value = d6(random)
  let spent = false
  if ((rerolls === 'ones' && value === 1) || (rerolls === 'failed' && !succeeds(value))) value = d6(random)
  else if (single && !succeeds(value)) {
    value = d6(random)
    spent = true
  }
  return { success: succeeds(value), critical: value !== 1 && value >= critical, value, spent }
}

export function attackSequence({ target, weapons, options, mortalWounds = [] }: CombatInput, random: () => number) {
  target = {
    ...target,
    groups: target.groups.map((group) => {
      const grants = (group.feelNoPainSources ?? []).filter((source) =>
        target.groups.some((owner) => owner.unit === source.unit && owner.models > 0),
      )
      const feelNoPain = Math.min(
        (group.feelNoPain === undefined ? target.feelNoPain : group.feelNoPain) ?? 7,
        ...grants.map((source) => source.value),
      )
      return { ...group, feelNoPain: feelNoPain === 7 ? null : feelNoPain, feelNoPainSources: [] }
    }),
  }
  const models = targetModels(target)
  const alive = target.groups.map((group) => group.models)
  let current = 0
  let killed = 0
  let remaining = target.groups[0]!.wounds - (target.groups[0]!.damage ?? 0) - (target.damage ?? 0)
  let damage = 0
  // Wound rolls happen before any save, so a pool uses the highest Toughness still on the battlefield (05.02.01).
  const toughness = () => {
    const surviving = target.groups.filter((_, index) => alive[index])
    return Math.max(
      ...(surviving.some((group) => group.bodyguard) ? surviving.filter((group) => group.bodyguard) : surviving).map(
        (group) => group.toughness,
      ),
    )
  }
  const destroyOne = () => {
    killed++
    alive[current]!--
    if (!alive[current]) current++
    const group = target.groups[current]
    remaining = (group?.wounds ?? 0) - (group && alive[current] === group.models ? (group.damage ?? 0) : 0)
  }
  const inflictMortals = (timing: 'before' | 'after') => {
    for (const ability of mortalWounds) {
      if (ability.timing !== timing) continue
      for (let attempt = 0; attempt < ability.rolls; attempt++) {
        if (killed === models) break
        const result = d6(random)
        const outcome = ability.outcomes.find((candidate) => result >= candidate.min && result <= candidate.max)
        if (!outcome) continue
        const wounds = roll(outcome.damage, random)
        for (let wound = 0; wound < wounds; wound++) {
          if (killed === models) break
          const protection = combatGroupProtection(target, target.groups[current]!)
          const feelNoPain = Math.min(
            protection.feelNoPain ?? 7,
            protection.mortalFeelNoPain ?? 7,
            ability.psychic ? (protection.psychicFeelNoPain ?? 7) : 7,
          )
          if (feelNoPain < 7 && d6(random) >= feelNoPain) continue
          damage++
          if (--remaining === 0) destroyOne()
        }
      }
    }
  }
  inflictMortals('before')
  if (killed === models) return { damage, killed }
  const ranged = options.phase === 'ranged'
  // Each single-die re-roll goes to the first roll of its kind that qualifies.
  const left = singleRerollCounts(options)
  // Likewise the phase's one change of a failed roll to an unmodified 6.
  let six = true
  // And its changes of an attack's Damage to 0, a use for fewer groups before one for more, then the phase's before the turn's.
  const holding = (use: string) => target.groups.filter((group) => group.zeroDamage?.some((held) => held.use === use)).length
  const zeroes = new Map(target.groups.flatMap((group) => (group.zeroDamage ?? []).map(({ use, attacks }) => [use, attacks] as const)))
  const zeroed = (allocated: boolean) => {
    const [use] = (target.groups[current]!.zeroDamage ?? [])
      .filter((held) => (held.when === 'allocated') === allocated && zeroes.get(held.use)! > 0)
      .toSorted((a, b) => holding(a.use) - holding(b.use) || Number(a.per === 'turn') - Number(b.per === 'turn'))
    if (use) zeroes.set(use.use, zeroes.get(use.use)! - 1)
    return Boolean(use)
  }
  for (const weapon of weapons) {
    if (killed === models) return { damage, killed }
    const faced = facedBy(target, weapon)
    const defending = toughness()
    const { skill, hitBonus, hitMinimum, rerolls: hitRerolls, criticals, woundBonus, wound } = attackRolls(weapon, options, defending)
    const halfRange = ranged && options.halfRange
    const inflict = (mortal = false) => {
      const protection = combatGroupProtection(faced, faced.groups[current]!)
      const feelNoPain = weapon.psychic
        ? Math.min(protection.feelNoPain ?? 7, protection.psychicFeelNoPain ?? 7)
        : (protection.feelNoPain ?? 7)
      const prevention = mortal ? Math.min(feelNoPain, protection.mortalFeelNoPain ?? 7) : feelNoPain
      let rolledDamage = roll(weapon.damage, random)
      if (rerollsDamage(weapon, protection, prevention, halfRange)(rolledDamage, remaining)) rolledDamage = roll(weapon.damage, random)
      else if (
        left.damage &&
        rerollsDamage({ ...weapon, damageReroll: 'any' }, protection, prevention, halfRange)(rolledDamage, remaining)
      ) {
        rolledDamage = roll(weapon.damage, random)
        left.damage--
      }
      const baseDamage = rolledDamage + (halfRange ? roll(weapon.melta, random) : 0)
      const rolled =
        baseDamage === 0 ? 0 : Math.max(1, Math.ceil(baseDamage / (protection.damageDivisor ?? 1) - (protection.damageReduction ?? 0)))
      let lost = rolled
      if (prevention < 7) {
        lost = 0
        for (let i = 0; i < rolled; i++) if (d6(random) < prevention) lost++
      }
      damage += Math.min(remaining, lost)
      remaining -= lost
      if (remaining <= 0) destroyOne()
    }
    const changed = (result: ReturnType<typeof check>, kind: 'hit' | 'wound') => {
      if (result.success || !six || weapon.unmodifiedSix !== kind) return result
      six = false
      return { success: true, critical: true, value: 6, spent: false }
    }
    const saves: boolean[] = []
    const resolveHit = (automatic: boolean) => {
      const result = automatic
        ? { success: true, critical: false, value: 0, spent: false }
        : changed(
            check(
              wound,
              woundBonus,
              weapon.criticalWound,
              weapon.twinLinked ? 'failed' : bestReroll(options.woundReroll, weapon.woundReroll),
              random,
              2,
              left.wound > 0,
            ),
            'wound',
          )
      if (result.spent) left.wound--
      if (!result.success) return
      if (weapon.successfulCriticalWound && result.value >= weapon.successfulCriticalWound) result.critical = true
      if (zeroed(true)) return
      if (weapon.devastating && result.critical) inflict(true)
      else saves.push(result.critical)
    }
    for (let carrier = 0; carrier < weapon.count; carrier++) {
      let rolled = roll(weapon.attacks, random)
      if (left.attacks && weapon.attacks.dice && (rolled - weapon.attacks.bonus) * 2 < weapon.attacks.sides + 1) {
        rolled = roll(weapon.attacks, random)
        left.attacks--
      }
      const attacks =
        rolled + (weapon.blast + (weapon.cleave ?? 0)) * Math.floor(models / 5) + (halfRange ? roll(weapon.rapidFire, random) : 0)
      for (let attack = 0; attack < attacks; attack++) {
        if (killed === models) break
        const hit = weapon.torrent
          ? { success: true, critical: false, value: 0, spent: false }
          : changed(
              check(
                skill,
                hitBonus,
                weapon.criticalHit ?? 6,
                hitRerolls ? bestReroll(options.hitReroll, weapon.hitReroll) : 'none',
                random,
                hitMinimum,
                left.hit > 0 && hitRerolls,
              ),
              'hit',
            )
        if (hit.spent) left.hit--
        if (!hit.success) continue
        if (weapon.successfulCriticalHit && hit.value >= weapon.successfulCriticalHit) hit.critical = true
        if (weapon.allHitsCritical && !weapon.torrent) hit.critical = true
        if (!criticals) hit.critical = false
        resolveHit(hit.critical && weapon.lethal && options.lethal)
        if (hit.critical && killed < models) {
          const sustained = roll(weapon.sustained, random)
          for (let extra = 0; extra < sustained; extra++) {
            if (killed === models) break
            resolveHit(false)
          }
        }
      }
    }
    // Re-rolls happen while the pool's saves are rolled, before any of them is allocated, so they judge the group current then.
    const rolling = faced.groups[current]!
    const rolls = saves
      .map((critical) => {
        const value = d6(random)
        const again =
          target.saveReroll === 'failed' ? !saveSucceeds(value, critical, rolling, weapon) : target.saveReroll === 'ones' && value === 1
        if (!again && left.save && !saveSucceeds(value, critical, rolling, weapon)) {
          left.save--
          return { value: d6(random), critical }
        }
        return { value: again ? d6(random) : value, critical }
      })
      .toSorted((a, b) => a.value - b.value || Number(a.critical) - Number(b.critical))
    // Save rolls resolve from lowest to highest against whichever group is current (05.04); equal rolls take ordinary wounds first.
    for (const save of rolls) {
      if (killed === models) return { damage, killed }
      if (saveSucceeds(save.value, save.critical, faced.groups[current]!, weapon)) continue
      if (zeroed(false)) continue
      inflict()
    }
  }
  inflictMortals('after')
  return { damage, killed }
}

/** Seeded sampling of the reference sequence, as distributions over models destroyed and wounds lost. */
export function sampleCombat(scenario: CombatInput, trials: number) {
  const input = combatSchema.parse(scenario)
  const kills = Array.from({ length: targetModels(input.target) + 1 }, () => 0)
  const damage = Array.from({ length: targetWounds(input.target) + 1 }, () => 0)
  const random = seededRandom(0x12345678)
  for (let i = 0; i < trials; i++) {
    const result = attackSequence(input, random)
    kills[result.killed]!++
    damage[result.damage]!++
  }
  return { kills: kills.map((count) => count / trials), damage: damage.map((count) => count / trials) }
}
