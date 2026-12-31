import type { Datasheet } from './datasheet'
import {
  COMBAT_PHASES,
  MAX_COMBAT_MODELS,
  atHalfRange,
  type CombatInput,
  type CombatOptions,
  type CombatWeapon,
  type CombatPhase,
} from './combat'
import { adjustCombatWeapon, type WeaponAdjustment } from './combatAdjustments'
import { remember } from './collections'
import type { CombatCarrier } from './combatLoadout'
import {
  combatPlan,
  combatWeapons,
  highestToughness,
  resolveShootingType,
  shootingTypeChoice,
  weaponInShootingType,
} from './combatProfiles'
import {
  combatRuleMortalSources,
  combatRuleProfiles,
  combatRuleSacrifices,
  combatRuleWeapons,
  snapShootingRoll,
  withMemberAttacks,
  type ActiveCombatRule,
} from './combatRules'
import type { StructuredDatasheetProfile } from './datasheet'
import { canonicalJson, compareText } from './text'

export const attachedProfilePrefix = (index: number) => `attached:${index}:`

/**
 * Set by `strongestWeaponPreferences` and never shown as a choice; weapons are never ordered by key, name or listed place, which differ
 * between a unit's catalogue and VS Data builds and would give the two different numbers.
 */
export const sequenceKey = (phase: CombatPhase) => `${phase}:sequence`
export const sequencePreference = (keys: readonly string[]) => JSON.stringify(keys)
const sequenceKeys = new Set(COMBAT_PHASES.map(sequenceKey))
/** The order is the search's own, never a choice to store, share or start a search from. */
export const withoutAttackOrder = (preferences: Readonly<Record<string, string>>) =>
  Object.fromEntries(Object.entries(preferences).filter(([key]) => !sequenceKeys.has(key)))

function sequenceOf(value: string | undefined): string[] {
  try {
    const parsed: unknown = value === undefined ? [] : JSON.parse(value)
    return Array.isArray(parsed) ? parsed.filter((key): key is string => typeof key === 'string') : []
  } catch {
    return []
  }
}

/** Cached because a search orders the same weapons often. */
const weaponText = new WeakMap<CombatWeapon, string>()

type BaseAttack = { weapons: CombatWeapon[]; mortalWounds: MortalAbility[]; profileIds: string[] }

/**
 * Weapons the preference leaves out follow by their characteristics, however the unit lists them; each key is a profile ID, under its
 * member's `attachedProfilePrefix` in an attached unit.
 */
function inAttackOrder(base: BaseAttack | null, keys: readonly string[], preference: string | undefined) {
  if (!base) return { base, sequence: [] }
  const wanted = sequenceOf(preference)
  const rank = (key: string) => {
    const at = wanted.indexOf(key)
    return at < 0 ? wanted.length : at
  }
  // Keys the preference names never tie, so only those it leaves out compare by characteristics.
  const characteristics = keys.length > 1 ? base.weapons.map((weapon) => remember(weaponText, weapon, () => canonicalJson(weapon))) : []
  const order = keys
    .map((_, index) => index)
    .toSorted((a, b) => rank(keys[a]!) - rank(keys[b]!) || compareText(characteristics[a]!, characteristics[b]!))
  return {
    base: { ...base, weapons: order.map((index) => base.weapons[index]!), profileIds: order.map((index) => base.profileIds[index]!) },
    sequence: order.map((index) => keys[index]!),
  }
}

export type CombatAttacker = {
  sheet: Datasheet
  carriers: readonly CombatCarrier[]
  models: number
  rules?: readonly ActiveCombatRule[]
  companions?: readonly CombatAttacker[]
  /** The whole unit's models where this is one member resolved apart from it, as a leader's weapon odds. */
  unitModels?: number
}
export type CombatOpponent = { keywords: readonly string[]; rules: readonly ActiveCombatRule[] }
export type CombatAttack = ReturnType<typeof combatAttacks>[CombatPhase]

type CarriedWeapon = { weapon: CombatWeapon | null; count: number; profile: StructuredDatasheetProfile }

function ruledAttack(
  attacker: CombatAttacker,
  defender: CombatOpponent,
  phase: CombatPhase,
  active: readonly CarriedWeapon[],
  scopedOptions: boolean,
) {
  let rules = attacker.rules ?? []
  let models = attacker.models
  let carried = active
  const sacrificed = combatRuleSacrifices(rules, phase, defender.keywords)
  if (sacrificed) {
    // Which model goes changes what is left only when models carry different weapons, and that choice is the player's.
    if (sacrificed <= models && active.every(({ count }) => count % models === 0)) {
      carried = active
        .map((weapon) => ({ ...weapon, count: weapon.count - (weapon.count / models) * sacrificed }))
        .filter(({ count }) => count > 0)
      models -= sacrificed
    } else rules = rules.map((rule) => ({ ...rule, effects: rule.effects.filter((effect) => !effect.mortalWounds?.sacrifice) }))
  }
  const mortals = combatRuleMortalSources(rules, phase, defender.keywords, carried, models, highestToughness(attacker.sheet))
  const weapons = combatRuleWeapons(
    // The defender's rules meet each weapon with the abilities the attacker's rules gave it.
    { ...attacker.sheet, profiles: carried.map(({ profile }) => profile) },
    combatRuleWeapons(attacker.sheet, carried, rules, 'attacker', phase, defender.keywords, scopedOptions).map((weapon, index) => ({
      weapon,
      count: weapon.count,
      profile: carried[index]!.profile,
    })),
    defender.rules,
    'defender',
    phase,
    attacker.sheet.keywords,
  )
  return { weapons, mortals, profileIds: carried.map(({ profile }) => profile.id) }
}

const attackOf = ({ weapons, mortals, profileIds }: ReturnType<typeof ruledAttack>) => ({
  weapons,
  mortalWounds: mortals.map(({ ability }) => ability),
  profileIds,
})

type MortalAbility = ReturnType<typeof combatRuleMortalSources>[number]['ability']

/**
 * An attached unit rolls a per-model effect its members share once for every model in it, so a cap bounds the whole unit's rolls. Any
 * other they share is rolled once: for attacking the target, as far as the farthest member reaches; by Toughness, for the toughest.
 */
function pooledMortals(members: readonly ReturnType<typeof combatRuleMortalSources>[]) {
  const pooled = new Map<string, MortalAbility>()
  return members.flatMap((mortals) => {
    // Two effects of one rule on the same terms are still two rolls, so each member's nth copy pools with the others' nth.
    const seen = new Map<string, number>()
    return mortals.flatMap(({ pool, ability }) => {
      if (!pool) return [ability]
      const occurrence = seen.get(pool) ?? 0
      seen.set(pool, occurrence + 1)
      const key = `${pool}\0${occurrence}`
      const held = pooled.get(key)
      if (held) {
        if (ability.withAttacks) held.range = held.range && ability.range && Math.max(held.range, ability.range)
        else held.rolls = ability.perModel ? held.rolls + ability.rolls : Math.max(held.rolls, ability.rolls)
        return []
      }
      const own = { ...ability }
      pooled.set(key, own)
      return [own]
    })
  })
}

/** No weapon preference changes these. */
export function attackerRuleProfiles(unit: CombatAttacker, defender: CombatOpponent) {
  const attacker = withMemberAttacks(unit)
  return [attacker, ...(attacker.companions ?? [])].map((member) =>
    combatRuleProfiles(member.sheet, member.rules ?? [], 'attacker', defender.keywords, defender.rules),
  )
}

type MemberAttack = { plan: ReturnType<typeof combatPlan>; ruled: ReturnType<typeof ruledAttack> | null }
export type CombatAttacksHeld = Map<string, MemberAttack>

/**
 * `held` keeps each member's attacks in a phase by the choices they read, for a search asking about one attacker, defender and set of
 * exclusions many times over.
 */
export function combatAttacks(
  unit: CombatAttacker,
  defender: CombatOpponent,
  preferences: Readonly<Record<string, string>>,
  excluded: Readonly<Record<CombatPhase, readonly string[]>>,
  sheets = attackerRuleProfiles(unit, defender),
  held?: CombatAttacksHeld,
) {
  const attacker = withMemberAttacks(unit)
  const members = [attacker, ...(attacker.companions ?? [])]
  const { types: shootingTypes, chosen: shootingType } = resolveShootingType(
    members.map((member, index) => ({ sheet: sheets[index]!, carriers: member.carriers })),
    defender.keywords,
    preferences,
    snapShootingRoll(attacker) !== undefined,
  )
  const memberAttack = (phase: CombatPhase, index: number, localPreferences: Readonly<Record<string, string>>, scopedOptions = false) => {
    const member = members[index]!
    const attack = (): MemberAttack => {
      const plan = combatPlan(
        sheets[index]!,
        member.carriers,
        defender.keywords,
        phase,
        localPreferences,
        new Set(excluded[phase]),
        shootingType,
      )
      return { plan, ruled: plan.errors.length ? null : ruledAttack(member, defender, phase, plan.active, scopedOptions) }
    }
    if (!held) return attack()
    // Every key `combatPlan` reads starts with its phase, and the attack order is no part of a member's attacks.
    const read = Object.entries(localPreferences).filter(([key]) => key.startsWith(`${phase}:`) && key !== sequenceKey(phase))
    return remember(held, JSON.stringify([phase, index, shootingType, read]), attack)
  }
  const phaseChoices = (phase: CombatPhase) =>
    phase === 'ranged' && shootingTypes.length > 1 ? [shootingTypeChoice(shootingTypes, shootingType)] : []
  if (attacker.companions?.length) {
    const attack = (phase: CombatPhase) => {
      const tooMany = members.reduce((total, member) => total + member.models, 0) > MAX_COMBAT_MODELS
      const parts = members.map((_, index) => {
        const prefix = index ? attachedProfilePrefix(index) : ''
        const localPreferences = Object.fromEntries(
          Object.entries(preferences)
            .filter(([key]) => !prefix || key.startsWith(prefix))
            .map(([key, value]) => [prefix ? key.slice(prefix.length) : key, value]),
        )
        const { plan, ruled } = memberAttack(phase, index, localPreferences, true)
        return { plan: { ...plan, choices: plan.choices.map((choice) => ({ ...choice, key: `${prefix}${choice.key}` })) }, ruled }
      })
      const base =
        !tooMany && parts.every((part) => part.ruled)
          ? {
              weapons: parts.flatMap((part) => part.ruled!.weapons),
              mortalWounds: pooledMortals(parts.map((part) => part.ruled!.mortals)),
              profileIds: parts.flatMap((part) => part.ruled!.profileIds),
            }
          : null
      const keys = parts.flatMap((part, index) =>
        (part.ruled?.profileIds ?? []).map((id) => `${index ? attachedProfilePrefix(index) : ''}${id}`),
      )
      return {
        plan: {
          used: parts.flatMap((part) => part.plan.used),
          active: parts.flatMap((part) => part.plan.active),
          choices: [...phaseChoices(phase), ...parts.flatMap((part) => part.plan.choices)],
          errors: [
            ...parts.flatMap((part) => part.plan.errors),
            ...(tooMany ? ['This attached unit exceeds the supported model limit.'] : []),
          ],
          weapons: parts.flatMap((part) => part.plan.weapons),
        },
        ...inAttackOrder(base, keys, preferences[sequenceKey(phase)]),
      }
    }
    return { ranged: attack('ranged'), melee: attack('melee') }
  }
  const attack = (phase: CombatPhase) => {
    const { plan, ruled } = memberAttack(phase, 0, preferences)
    const base = ruled && attackOf(ruled)
    return {
      plan: { ...plan, choices: [...phaseChoices(phase), ...plan.choices] },
      ...inAttackOrder(base, base?.profileIds ?? [], preferences[sequenceKey(phase)]),
    }
  }
  return { ranged: attack('ranged'), melee: attack('melee') }
}

/**
 * Beyond its variant's distance (`conversionAt`), else, for a profile without it (`savedConversion`), beyond half its Range. Without a
 * set distance the Shooting phase's half-range choice stands for it, as every Conversion distance VS Data types is half its weapon's
 * printed Range.
 */
function withConversion(weapon: CombatWeapon, options: CombatOptions): CombatWeapon {
  if (!weapon.conversion) return weapon
  const at = weapon.conversionAt
  const within = at
    ? options.phase === 'ranged' && (options.halfRange || (options.distance !== undefined && options.distance <= at.beyondInches))
    : atHalfRange(weapon, options)
  return within ? weapon : { ...weapon, [weapon.conversion]: Math.min(weapon[weapon.conversion] ?? 6, at?.criticalHit ?? 4) }
}

/** Null when nothing in the phase can attack. */
export function combatAttackInput(
  { base }: Pick<CombatAttack, 'base'>,
  target: CombatInput['target'] | null,
  options: CombatOptions,
  adjustment: WeaponAdjustment,
): CombatInput | null {
  return target && base && (base.weapons.length || base.mortalWounds.length)
    ? {
        target,
        weapons: base.weapons.map((weapon) => withConversion(adjustCombatWeapon(weapon, adjustment), options)),
        options,
        ...(base.mortalWounds.length ? { mortalWounds: base.mortalWounds } : {}),
      }
    : null
}

/** Resolved alone by every model carrying it. */
export function combatWeaponInputs(
  member: CombatAttacker,
  defender: CombatOpponent,
  phase: CombatPhase,
  target: CombatInput['target'],
  options: CombatOptions,
  adjustment: WeaponAdjustment,
  preferences: Readonly<Record<string, string>> = {},
) {
  const attacker = withMemberAttacks(member)
  const sheet = combatRuleProfiles(attacker.sheet, attacker.rules ?? [], 'attacker', defender.keywords, defender.rules)
  const { chosen } = resolveShootingType(
    [{ sheet, carriers: attacker.carriers }, ...(attacker.companions ?? [])],
    defender.keywords,
    preferences,
    snapShootingRoll(attacker) !== undefined,
  )
  return combatWeapons(sheet, defender.keywords, phase).flatMap(({ profile, weapon: printed }) => {
    const weapon = phase === 'ranged' && printed ? weaponInShootingType(sheet, profile, printed, chosen) : printed
    if (!weapon) return []
    const base = attackOf(
      ruledAttack(attacker, defender, phase, [{ weapon, count: weapon.count, profile }], Boolean(attacker.companions?.length)),
    )
    const input = combatAttackInput({ base }, target, options, adjustment)
    return input ? [{ profile, input }] : []
  })
}
