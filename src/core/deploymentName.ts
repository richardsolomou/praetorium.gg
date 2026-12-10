import { sameMissionId } from './legacyIds'
import { routeSlug } from './slug'

/** The deployment a battle's stored id names, by its current id, a retired one, or the slug of its name. */
export function deploymentFor<T extends { id: string; name: string }>(id: string | null, deployments: readonly T[] = []): T | null {
  return (
    deployments.find((deployment) => sameMissionId(deployment.id, id)) ??
    deployments.find((deployment) => routeSlug(deployment.name) === id) ??
    null
  )
}

export function deploymentName(id: string | null, deployments: readonly { id: string; name: string }[] = []): string | null {
  return deploymentFor(id, deployments)?.name ?? null
}
