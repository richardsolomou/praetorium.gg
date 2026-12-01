import type { Datasheet } from './datasheet'
import { MAX_COMBAT_MODELS, atHalfRange, type CombatInput, type CombatOptions, type CombatWeapon, type CombatPhase } from './combat'
import { adjustCombatWeapon, type WeaponAdjustment } from './combatAdjustments'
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
  withMemberAttacks,
  type ActiveCombatRule,
} from './combatRules'
import type { StructuredDatasheetProfile } from './datasheet'

/** Keeps the profile ids of the unit at this position in an attached group apart from the others'. */
export const attachedProfilePrefix = (index: number) => `attached:${index}:`

export type CombatAttacker = {
  sheet: Datasheet
  carriers: readonly CombatCarrier[]
  models: number
  rules?: readonly ActiveCombatRule[]
  companions?: readonly CombatAttacker[]
}
export type CombatOpponent = { keywords: readonly string[]; rules: readonly ActiveCombatRule[] }
export type CombatAttack = ReturnType<typeof combatAttacks>[CombatPhase]

type CarriedWeapon = { weapon: CombatWeapon | null; count: number; profile: StructuredDatasheetProfile }

/** The weapons and separate mortal wounds an attack makes once both units' rules apply. */
function ruledAttack(
  attacker: CombatAttacker,
  defender: CombatOpponent,
  phase: CombatPhase,
  active: readonly CarriedWeapon[],
  scopedOptions = false,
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
    attacker.sheet,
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
 * An attached unit rolls a per-model mortal wound effect its members share once, for every model in it, so a cap such
 * as "to a maximum of 6" bounds the whole unit's rolls rather than each member's. Effects pool by their rule, the weapon
 * they need and their own terms, so two effects of one rule stay apart.
 */
function pooledMortals(members: readonly ReturnType<typeof combatRuleMortalSources>[]) {
  const pooled = new Map<string, MortalAbility>()
  return members.flatMap((mortals) => {
    const seen = new Map<string, number>()
    return mortals.flatMap(({ rule, weapon, ability }) => {
      if (!ability.perModel) return [ability]
      const outcomes = ability.outcomes.toSorted((left, right) => left.min - right.min)
      const terms = `${rule}\0${weapon ?? ''}\0${JSON.stringify({ ...ability, rolls: 0, outcomes })}`
      const occurrence = seen.get(terms) ?? 0
      seen.set(terms, occurrence + 1)
      const key = `${terms}\0${occurrence}`
      const held = pooled.get(key)
      if (held) {
        held.rolls += ability.rolls
        return []
      }
      const own = { ...ability }
      pooled.set(key, own)
      return [own]
    })
  })
}

/** Which weapons attack in each phase once the attacker's and the defender's rules apply. */
/** Each member's datasheet with its rules applied against the defender, which no weapon preference changes. */
export function attackerRuleProfiles(unit: CombatAttacker, defender: CombatOpponent) {
  const attacker = withMemberAttacks(unit)
  return [attacker, ...(attacker.companions ?? [])].map((member) =>
    combatRuleProfiles(member.sheet, member.rules ?? [], 'attacker', defender.keywords, defender.rules),
  )
}

export function combatAttacks(
  unit: CombatAttacker,
  defender: CombatOpponent,
  preferences: Readonly<Record<string, string>>,
  excluded: Readonly<Record<CombatPhase, readonly string[]>>,
  sheets = attackerRuleProfiles(unit, defender),
) {
  const attacker = withMemberAttacks(unit)
  const members = [attacker, ...(attacker.companions ?? [])]
  const { types: shootingTypes, chosen: shootingType } = resolveShootingType(
    members.map((member, index) => ({ sheet: sheets[index]!, carriers: member.carriers })),
    defender.keywords,
    preferences,
  )
  const phaseChoices = (phase: CombatPhase) =>
    phase === 'ranged' && shootingTypes.length > 1 ? [shootingTypeChoice(shootingTypes, shootingType)] : []
  if (attacker.companions?.length) {
    const attack = (phase: CombatPhase) => {
      const tooMany = members.reduce((total, member) => total + member.models, 0) > MAX_COMBAT_MODELS
      const parts = members.map((member, index) => {
        const prefix = index ? attachedProfilePrefix(index) : ''
        const localPreferences = Object.fromEntries(
          Object.entries(preferences)
            .filter(([key]) => !prefix || key.startsWith(prefix))
            .map(([key, value]) => [prefix ? key.slice(prefix.length) : key, value]),
        )
        const plan = combatPlan(
          sheets[index]!,
          member.carriers,
          defender.keywords,
          phase,
          localPreferences,
          new Set(excluded[phase]),
          shootingType,
        )
        return {
          plan: { ...plan, choices: plan.choices.map((choice) => ({ ...choice, key: `${prefix}${choice.key}` })) },
          ruled: plan.errors.length ? null : ruledAttack(member, defender, phase, plan.active, true),
        }
      })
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
        base:
          !tooMany && parts.every((part) => part.ruled)
            ? {
                weapons: parts.flatMap((part) => part.ruled!.weapons),
                mortalWounds: pooledMortals(parts.map((part) => part.ruled!.mortals)),
                profileIds: parts.flatMap((part) => part.ruled!.profileIds),
              }
            : null,
      }
    }
    return { ranged: attack('ranged'), melee: attack('melee') }
  }
  const attack = (phase: CombatPhase) => {
    const plan = combatPlan(sheets[0]!, attacker.carriers, defender.keywords, phase, preferences, new Set(excluded[phase]), shootingType)
    return {
      plan: { ...plan, choices: [...phaseChoices(phase), ...plan.choices] },
      base: plan.errors.length ? null : attackOf(ruledAttack(attacker, defender, phase, plan.active)),
    }
  }
  return { ranged: attack('ranged'), melee: attack('melee') }
}

/** Every printed Conversion distance is half its weapon's range, so being within half range decides whether it applies. */
function withConversion(weapon: CombatWeapon, options: CombatOptions): CombatWeapon {
  return weapon.conversion && !atHalfRange(weapon, options)
    ? { ...weapon, [weapon.conversion]: Math.min(weapon[weapon.conversion] ?? 6, 4) }
    : weapon
}

/** The calculation for one phase, or null when nothing in it can attack. */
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

/** Each weapon profile the attacker carries in a phase, resolved alone by every model carrying it. */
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
