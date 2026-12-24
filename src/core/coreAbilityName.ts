import type { CoreAbility } from './vsDataConstruction'

/** A core ability VS Data types for the whole unit, by the name a datasheet prints it under; none for one it prints otherwise. */
export function coreAbilityName(core: CoreAbility): string | undefined {
  switch (core.ability) {
    case 'feel-no-pain':
      return `Feel No Pain ${core.threshold}+`
    case 'scouts':
      return `Scouts ${core.inches}"`
    case 'deadly-demise':
      return `Deadly Demise ${core.mortalWounds}`
    // A distance is printed with it, as a Ravenwing Darkshroud's Lone Operative 15" is.
    case 'lone-operative':
      return core.inches ? `Lone Operative ${core.inches}"` : 'Lone Operative'
    // As the Core Rules name it, which a word-by-word capital splits otherwise.
    case 'super-heavy-walker':
      return 'Super-Heavy Walker'
    case 'damaged':
      return undefined
    default:
      return core.ability
        .split('-')
        .map((word) => word[0]!.toUpperCase() + word.slice(1))
        .join(' ')
  }
}

/** The core abilities VS Data types with no value, as `coreAbilityName` names them, which a shared rule of that name stands for. */
const PLAIN_CORE = ['deep-strike', 'fights-first', 'hover', 'infiltrators', 'leader', 'stealth', 'super-heavy-walker', 'support'] as const
export const isPlainCore = (rule: string): rule is (typeof PLAIN_CORE)[number] => (PLAIN_CORE as readonly string[]).includes(rule)
