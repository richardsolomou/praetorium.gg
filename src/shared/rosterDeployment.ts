import type { Datasheet } from '../core/datasheet'
import type { CoreAbility } from '../core/vsDataConstruction'
import { abilityKey } from './vsDataAbilities'
import { everyModelHas } from './vsDataCoreAbilities'

/** An ability something gives a unit, with the core ability it is where VS Data types it, as a granted Deep Strike. */
export type GrantedAbility = Pick<Datasheet['abilities'][number], 'name' | 'core'>

type Deploying = 'deep-strike' | 'infiltrators' | 'scouts'
const NAMED: Record<Deploying, (name: string) => boolean> = {
  'deep-strike': (name) => name.includes('deep strike'),
  infiltrators: (name) => name.includes('infiltrator'),
  scouts: (name) => name.startsWith('scouts'),
}

/** The deployment abilities a granted ability is: the core ability VS Data types for it, else those its name reads as. */
export function grantedDeployment({ name, core }: GrantedAbility): Deploying[] {
  const named = name.toLocaleLowerCase()
  return (Object.keys(NAMED) as Deploying[]).filter((ability) => (core ? core.ability === ability : NAMED[ability](named)))
}

// A removal names an ability as printed, its value included, as Scouts 6".
const kept = ({ own, removed = [] }: { own: readonly CoreAbility[]; removed?: readonly string[] }) =>
  own.filter((held) => !removed.some((name) => abilityKey(name).startsWith(abilityKey(held.ability))))

/**
 * A unit's deployment abilities and how it embarks, from the names of the abilities it holds. Where VS Data records the
 * datasheet's core abilities, they stand for its own Deep Strike, Infiltrators and Scouts, and only what its wargear,
 * Enhancements and leaders give it (`granted`) adds to them, by the core ability VS Data types for each, else by its
 * name; those something it takes removes (`removed`) go first, so a grant can still add one back.
 */
export function deploymentRules(
  abilityNames: readonly string[],
  vs?: { own: readonly CoreAbility[]; granted: readonly GrantedAbility[]; removed?: readonly string[] },
) {
  const abilities = new Set(abilityNames.map((ability) => ability.toLocaleLowerCase()))
  const deploying: readonly GrantedAbility[] = vs ? vs.granted : abilityNames.map((name) => ({ name }))
  const has = (ability: Deploying) =>
    (vs !== undefined && everyModelHas(kept(vs), ability)) || deploying.some((granted) => grantedDeployment(granted).includes(ability))
  return {
    formationOptions: has('deep-strike') ? (['deep-strike'] as const) : [],
    prebattleRules: [...(has('infiltrators') ? (['infiltrators'] as const) : []), ...(has('scouts') ? (['scouts'] as const) : [])],
    ...(['authority of the inquisition', 'attachés'].some((name) => abilities.has(name)) ? { embarksWithBodyguard: true } : {}),
    ...(abilities.has('loyal protector') ? { embarksWithBodyguard: true, embarkedSpace: 3 } : {}),
  }
}
