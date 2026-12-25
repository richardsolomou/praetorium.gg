import type { CombatWeapon, DiceExpression } from './combat'
import type { CombatRule } from './combatRules'

export const flat = (bonus: number): DiceExpression => ({ dice: 0, sides: 6, bonus })
export const D3: DiceExpression = { dice: 1, sides: 3, bonus: 0 }
export const D6: DiceExpression = { dice: 1, sides: 6, bonus: 0 }

/** Characteristics as a datasheet profile lists them. */
export const profileValues = (stats: Record<string, string>) => Object.entries(stats).map(([name, value]) => ({ name, value }))

/** One attack hitting on 3+ at Strength 4, for one damage and with no abilities. */
export const weaponFixture = (overrides: Partial<CombatWeapon> = {}): CombatWeapon => ({
  count: 1,
  attacks: flat(1),
  skill: 3,
  strength: 4,
  ap: 0,
  damage: flat(1),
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
  ...overrides,
})

export const ruleFixture = (description: string, extra: Partial<CombatRule> = {}): CombatRule => ({
  id: 'buff',
  name: 'Buff',
  source: 'Source',
  scope: 'unit',
  models: 1,
  description,
  ...extra,
})
