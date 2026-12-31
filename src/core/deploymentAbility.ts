import type { CoreAbility } from './vsDataConstruction'

export type DeploymentAbility = 'deep-strike' | 'infiltrators' | 'scouts'
const DEPLOYING: readonly CoreAbility['ability'][] = ['deep-strike', 'infiltrators', 'scouts'] satisfies DeploymentAbility[]

/** The core ability VS Data types for a grant; one it types none for deploys nothing, whatever its name. */
export function grantedDeployment({ core }: { core?: Pick<CoreAbility, 'ability'> }): DeploymentAbility | undefined {
  return core && DEPLOYING.includes(core.ability) ? (core.ability as DeploymentAbility) : undefined
}
