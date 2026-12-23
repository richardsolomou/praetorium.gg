import { COMBAT_PHASES } from './combat'
import type { CombatRule, CombatRuleEffect } from './combatRules'
import type { CustomUnit } from './customUnits'

type Grants = NonNullable<NonNullable<CustomUnit['abilities']>[number]['grants']>

/** A Sustained Hits amount as a weapon keyword prints it, as `Sustained Hits D3`. */
function amountText(amount: NonNullable<Grants['sustained']>) {
  if (typeof amount === 'number') return String(amount)
  if (!amount.dice) return String(amount.bonus)
  return `${amount.dice > 1 ? amount.dice : ''}D${amount.sides}${amount.bonus ? `+${amount.bonus}` : ''}`
}

/** What an ability's grants do in both phases, each effect the bearer's alone unless the ability reaches its attached unit. */
function grantedEffects(grants: Grants | undefined, attachedUnit: boolean): CombatRuleEffect[] {
  if (!grants) return []
  const reach = attachedUnit ? {} : { bearerOnly: true as const }
  const phases = [...COMBAT_PHASES]
  const attack = (effect: Omit<CombatRuleEffect, 'role' | 'phases'>): CombatRuleEffect => ({
    role: 'attacker',
    phases,
    ...effect,
    ...reach,
  })
  return [
    ...(grants.lethal ? [attack({ keyword: 'Lethal Hits' })] : []),
    ...(grants.sustained ? [attack({ keyword: `Sustained Hits ${amountText(grants.sustained)}` })] : []),
    ...(grants.devastating ? [attack({ keyword: 'Devastating Wounds' })] : []),
    // As the simulator's own damage re-roll grants it (`combatAdjustments`): re-rolling a Damage roll of 1.
    ...(grants.damageReroll ? [attack({ damageReroll: 'ones' })] : []),
    ...(grants.hitReroll && grants.hitReroll !== 'none' ? [attack({ options: { hitReroll: grants.hitReroll } })] : []),
    ...(grants.woundReroll && grants.woundReroll !== 'none' ? [attack({ options: { woundReroll: grants.woundReroll } })] : []),
    ...(grants.feelNoPain ? [{ role: 'defender' as const, phases, feelNoPain: grants.feelNoPain, ...reach }] : []),
  ]
}

/**
 * The abilities a player wrote for a custom unit named `source`, the member `owner` names in its attached unit, as rules
 * read by their grants alone, never their words: each applies its grants unless switched off, and one granting nothing is
 * listed as not calculated. With `attached`, they are the rules it brings the other members of the attached unit it
 * stands in. Each is one rule by its owner and place wherever it is listed, so its copies share one switch and another
 * member's never stands for it.
 */
export function customAbilityRules(custom: CustomUnit | undefined, source: string, owner: string, attached = false): CombatRule[] {
  return (custom?.abilities ?? []).map((ability, at) => {
    const effects = grantedEffects(ability.grants, Boolean(ability.attachedUnit))
    return {
      id: `custom:${owner}:${at}`,
      name: ability.name,
      customAbility: `${owner}:${at}`,
      source,
      description: ability.description,
      ...(attached ? { scope: 'attached' as const } : { scope: 'unit' as const, own: true as const }),
      reading: {
        compiled: effects.length ? { choices: [{ label: 'Active', effects }], defaultChoice: 1 } : null,
        legacy: [],
        legacyDefault: 0,
        roles: effects.length ? [...new Set(effects.map((effect) => effect.role))] : ['attacker', 'defender'],
      },
    }
  })
}
