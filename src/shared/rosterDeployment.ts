import type { Datasheet } from '../core/datasheet'
import { grantedDeployment, type DeploymentAbility } from '../core/deploymentAbility'
import type { CoreAbility } from '../core/vsDataConstruction'
import { abilityKey } from './vsDataAbilities'
import { everyModelHas } from './vsDataCoreAbilities'

/** `core` is the core ability it is where VS Data types it, as a granted Deep Strike. */
export type GrantedAbility = Pick<Datasheet['abilities'][number], 'name' | 'core'>

// VS Data names a removed ability as printed, its value included, as Scouts 6", and types no core
// ability for it yet, so a removal still matches the held one by name.
const kept = ({ own, removed = [] }: { own: readonly CoreAbility[]; removed?: readonly string[] }) =>
  own.filter((held) => !removed.some((name) => abilityKey(name).startsWith(abilityKey(held.ability))))

/**
 * `own` is the core abilities VS Data records for the datasheet, none where it records the unit
 * without them, and only `granted` adds to them; `removed` go first, so a grant can still add one
 * back. `abilityNames` only say who embarks with its bodyguard.
 */
export function deploymentRules(
  abilityNames: readonly string[],
  vs: { own: readonly CoreAbility[]; granted: readonly GrantedAbility[]; removed?: readonly string[] },
) {
  const abilities = new Set(abilityNames.map((ability) => ability.toLocaleLowerCase()))
  const has = (ability: DeploymentAbility) =>
    everyModelHas(kept(vs), ability) || vs.granted.some((granted) => grantedDeployment(granted) === ability)
  return {
    formationOptions: has('deep-strike') ? (['deep-strike'] as const) : [],
    prebattleRules: [...(has('infiltrators') ? (['infiltrators'] as const) : []), ...(has('scouts') ? (['scouts'] as const) : [])],
    ...(['authority of the inquisition', 'attachés'].some((name) => abilities.has(name)) ? { embarksWithBodyguard: true } : {}),
    ...(abilities.has('loyal protector') ? { embarksWithBodyguard: true, embarkedSpace: 3 } : {}),
  }
}
