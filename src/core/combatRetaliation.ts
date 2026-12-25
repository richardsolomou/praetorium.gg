import {
  calculateCombat,
  type CombatInput,
  type CombatPhase,
  type CombatResult,
  type CombatWorkBudget,
  MAX_MORTAL_ABILITIES,
} from './combat'
import { combatKeywordPhraseMatches } from './combatKeywords'
import { carriedCount, type CombatCarrier } from './combatLoadout'
import { combatMatchup, type CombatantSnapshot, JOINT_COMBINATIONS, noExclusions, weaponChoice } from './combatMatchup'
import { combatTextKey } from './combatRuleCompiler'
import { type ActiveCombatRule, type CombatRuleEffect, fightsBack, withBearerEffects } from './combatRules'
import { combatAtHealth } from './combatSurvivors'
import type { CombatMember } from './combatUnit'
import { weaponPhase } from './datasheetStructure'

/**
 * What a defender's rule does to its attackers once its models are destroyed: the attacks of models that stay in play to
 * make them, or mortal wounds on the unit that destroyed one.
 */
export type CombatRetaliation = {
  rule: string
  /** When the models attack: once their attackers have finished, or as their own unit fights. */
  when: 'after-attacker' | 'with-unit'
  /** How many of the defender's models the rule holds for: losing none of them is what counts as nothing. */
  models: number
  /** The player switched the rule on (`ActiveCombatRule.switchedOn`), so it is answered for even where it does nothing. */
  switchedOn?: true
  /**
   * What the attackers lose, over every outcome of the attack: one that destroys no model the rule holds for counts as
   * losing nothing, as the attack's own averages count one that does no damage.
   */
  result: CombatResult
}
/** A rule whose answer can't be worked out, and why. */
export type RefusedRetaliation = { rule: string; error: string }

type Member = { unit: CombatMember; rules: readonly ActiveCombatRule[] }
type Weights = number[]

const chooses = (total: number, taken: number) => {
  let ways = 1
  for (let at = 1; at <= taken; at++) ways = (ways * (total - taken + at)) / at
  return ways
}
/** How many of `fallen` models stay, each on its own roll. */
const staying = (fallen: number, chance: number): Weights =>
  Array.from({ length: fallen + 1 }, (_, stay) => chooses(fallen, stay) * chance ** stay * (1 - chance) ** (fallen - stay))
const rollChance = (min: number | undefined) => (min ? (7 - min) / 6 : 1)

/** The member with only the weapons it can use in the phase, as models that carry the same ones there fight alike. */
function armedFor(member: CombatMember, phase: CombatPhase): CombatMember {
  const used = member.sheet.profiles.filter((profile) => weaponPhase(profile.type) === phase)
  const ids = new Set(used.map((profile) => profile.id))
  const carrying = (carrier: CombatCarrier): CombatCarrier => ({
    ...carrier,
    weapons: carrier.weapons.filter((weapon) =>
      weapon.profileIds
        ? weapon.profileIds.some((id) => ids.has(id))
        : used.some((profile) => carriedCount({ ...carrier, weapons: [weapon] }, profile) > 0),
    ),
  })
  return { ...member, carriers: member.carriers.map(carrying) }
}

const reaches = (effect: CombatRuleEffect, member: CombatMember) =>
  !effect.modelKeywords ||
  effect.modelKeywords.some((phrase) => combatKeywordPhraseMatches(combatTextKey(phrase), member.sheet.keywords.map(combatTextKey)))

/**
 * How many models each member loses for every number the attack destroys, as attacks are allocated: the groups in order,
 * `members[group]` naming the member each belongs to.
 */
function lossesByMember(groups: CombatInput['target']['groups'], members: readonly number[], count: number) {
  return (kills: number) => {
    const lost = Array.from({ length: count }, () => 0)
    let left = kills
    groups.forEach((group, at) => {
      const taken = Math.min(left, group.models)
      lost[members[at]!]! += taken
      left -= taken
    })
    return lost
  }
}

const NOTHING: CombatResult = { damage: [1], kills: [1], meanDamage: 0, meanKills: 0, wipe: 0 }
/** The outcomes of several calculations on one target, each as likely as its weight; what is left over loses nothing. */
function mixed(parts: readonly { weight: number; result: CombatResult }[]): CombatResult {
  const cells = (field: 'damage' | 'kills') => {
    const total: Weights = Array.from({ length: Math.max(...parts.map(({ result }) => result[field].length)) }, () => 0)
    for (const { weight, result } of parts) result[field].forEach((chance, at) => (total[at]! += weight * chance))
    total[0]! += 1 - parts.reduce((sum, { weight }) => sum + weight, 0)
    return total
  }
  const [damage, kills] = [cells('damage'), cells('kills')]
  const mean = (weights: Weights) => weights.reduce((sum, chance, at) => sum + chance * at, 0)
  return { damage, kills, meanDamage: mean(damage), meanKills: mean(kills), wipe: kills.at(-1)! }
}

/**
 * What the defender's rules do to the attackers once the attack has destroyed models, worked out from the exact chance of
 * each number destroyed (`struck`, the phase alone). Models that fight again are the ones that fell, in allocation order,
 * against the attackers as they stand, each number of them with the melee weapon that does most, in the order of the
 * weapons' characteristics; their attacks are counted alone, never with those of models still standing. A rule whose fallen
 * models carry different weapons is refused, as which of them fell is the player's to say.
 */
export function combatRetaliations(
  attacker: CombatantSnapshot,
  defender: CombatantSnapshot,
  phase: CombatPhase,
  struck: CombatResult,
  { allocation = [], maxWork }: { allocation?: readonly string[]; maxWork?: number | CombatWorkBudget } = {},
): (CombatRetaliation | RefusedRetaliation)[] {
  const holdsOne = (member: CombatMember) => member.rules?.some((rule) => rule.effects.some(fightsBack))
  if (![defender, ...(defender.companions ?? [])].some(holdsOne)) return []
  const target = combatMatchup(attacker, defender, { preferences: {}, excluded: noExclusions(), allocation }).target
  if (!target?.target) return []
  const unit = withBearerEffects(defender)
  const members: Member[] = [unit, ...(unit.companions ?? [])].map((member) => ({ unit: member, rules: member.rules ?? [] }))
  const lossesOf = lossesByMember(target.target.groups, target.members, members.length)
  const outcomes = struck.kills.flatMap((chance, kills) => (chance > 0 && kills > 0 ? [{ chance, lost: lossesOf(kills) }] : []))
  /** What `standing` models of each member do to the attackers with their best weapons, or why it can't be worked out. */
  const strike = (standing: readonly number[]): CombatResult | string => {
    const left = members.flatMap(({ unit: member }, at) => {
      if (!standing[at]) return []
      const { companions: _companions, ...alone } = armedFor(member, phase)
      return [combatAtHealth(alone, { models: standing[at], startingModels: member.startingModels ?? member.models, damage: 0 })]
    })
    if (left.some((member) => member.allocationRequired)) return 'Its models carry different weapons, so which ones fell is unknown.'
    const [first, ...companions] = left
    const inputs: CombatInput[] = []
    /** Every choice of weapon and weapon mode, each taken as the ones before it reveal it; why not, where one can't be built. */
    const extend = (preferences: Record<string, string>): string | undefined => {
      const matchup = combatMatchup({ ...first!, companions }, attacker, { preferences, excluded: noExclusions(), allocation: [] })
      const open = matchup.plans[phase]?.choices.find(
        (choice) => !(choice.key in preferences) && choice.options.length > 1 && weaponChoice(choice.key),
      )
      if (open)
        return open.options.reduce<string | undefined>(
          (failed, option) => failed ?? extend({ ...preferences, [open.key]: option.value }),
          undefined,
        )
      const input = matchup.scenario(phase, {})
      if (!input) return matchup.plans[phase]?.errors[0] ?? matchup.target?.error ?? 'Its attacks could not be built.'
      return inputs.push(input) > JOINT_COMBINATIONS ? 'Its models have too many weapon choices.' : undefined
    }
    const failed = extend({})
    if (failed) return failed
    return inputs
      .map((input) => calculateCombat(input, maxWork))
      .reduce((best, result) => (result.meanDamage > best.meanDamage ? result : best))
  }
  const rules = new Map<string, { name: string; effect: CombatRuleEffect; on: { switchedOn?: true } }>()
  for (const { rules: held } of members)
    for (const rule of held)
      rule.effects.forEach((effect, at) => {
        if (fightsBack(effect) && effect.phases.includes(phase))
          rules.set(`${rule.name}\0${at}`, { name: rule.name, effect, on: rule.switchedOn ? { switchedOn: true } : {} })
      })
  return [...rules.values()].map(({ name, effect, on }): CombatRetaliation | RefusedRetaliation => {
    const holds = members.map(
      ({ unit: member, rules: held }) =>
        reaches(effect, member) &&
        held.some((rule) => rule.name === name && rule.effects.some((own) => JSON.stringify(own) === JSON.stringify(effect))),
    )
    const covered = members.reduce((total, { unit: member }, at) => total + (holds[at] ? member.models : 0), 0)
    try {
      if (effect.mortalWounds?.onDestroyer) {
        /** The chance of each number of the rule's own models destroyed, every one of which rolls. */
        const fallen = new Map<number, number>()
        for (const { chance, lost } of outcomes) {
          const own = lost.reduce((total, models, at) => total + (holds[at] ? models : 0), 0)
          if (own) fallen.set(own, (fallen.get(own) ?? 0) + chance)
        }
        if ([...fallen.keys()].some((own) => own > MAX_MORTAL_ABILITIES))
          return { rule: name, error: 'Too many of its models can be destroyed to work out.' }
        const matchup = combatMatchup(unit, attacker, { preferences: {}, excluded: noExclusions(), allocation: [] })
        const defences = matchup.defencesIn(phase, {})
        if (!defences) return { rule: name, error: 'The attackers’ defences could not be read.' }
        const { onDestroyer: _onDestroyer, ...ability } = effect.mortalWounds
        // They come of the attack that destroyed the model, so a Feel No Pain the attackers share holds as it does for one.
        const options = matchup.options(phase, {})
        const rolled = (own: number): CombatInput => ({
          target: defences,
          weapons: [],
          options,
          // One ability for each model, as a most the rule sets caps what each inflicts, not all of them together.
          mortalWounds: Array.from({ length: own }, () => ({ ...ability, withAttacks: true as const })),
        })
        const parts = [...fallen].map(([own, weight]) => ({ weight, result: calculateCombat(rolled(own), maxWork) }))
        return { rule: name, when: 'after-attacker', models: covered, ...on, result: parts.length ? mixed(parts) : NOTHING }
      }
      const { min, when } = effect.afterDestroyed!
      const chance = rollChance(min)
      const standing = new Map<string, { models: number[]; weight: number }>()
      for (const { chance: struckChance, lost } of outcomes) {
        let made = [{ models: [] as number[], weight: struckChance }]
        lost.forEach((fallen, at) => {
          const stay = holds[at] ? staying(fallen, chance) : [1]
          made = made.flatMap((entry) =>
            stay.map((weight, models) => ({ models: [...entry.models, models], weight: entry.weight * weight })),
          )
        })
        for (const { models, weight } of made) {
          if (!weight || !models.some(Boolean)) continue
          const key = models.join()
          const held = standing.get(key)
          if (held) held.weight += weight
          else standing.set(key, { models, weight })
        }
      }
      if (!standing.size) return { rule: name, when, models: covered, ...on, result: NOTHING }
      const parts: { weight: number; result: CombatResult }[] = []
      for (const { models, weight } of standing.values()) {
        const result = strike(models)
        if (typeof result === 'string') return { rule: name, error: result }
        parts.push({ weight, result })
      }
      return { rule: name, when, models: covered, ...on, result: mixed(parts) }
    } catch (error) {
      return { rule: name, error: error instanceof Error ? error.message : 'The simulation failed.' }
    }
  })
}
