import type { DeploymentPlan } from '../../../../contracts/deploymentPlans'
import type { PlannerUnit } from './useRosterBases'

/** Whether a saved plan still places its roster: `unknown` while a unit's bases load or couldn't be read. */
export type PlanFit = 'fits' | 'stale' | 'unknown'

/**
 * A plan fits only the roster version it was made on, and only while each unit it placed still expands to the same
 * bases in the same order. Keeping a list's translations can change a pick's bases at the same version, so the version
 * alone can't tell. A stale plan is never remapped: the player makes a new one.
 */
export function planFit(
  plan: Pick<DeploymentPlan, 'rosterVersion' | 'placements'>,
  rosterVersion: number,
  units: readonly PlannerUnit[],
): PlanFit {
  if (plan.rosterVersion !== rosterVersion) return 'stale'
  let unknown = false
  for (const placed of plan.placements.units) {
    const unit = units.find((each) => each.pick === placed.pick)
    if (!unit) return 'stale'
    if (unit.bases === undefined || unit.failed) unknown = true
    else if (unit.bases?.length !== placed.models.length || placed.models.some((model, index) => model.base !== unit.bases![index]!.key))
      return 'stale'
  }
  return unknown ? 'unknown' : 'fits'
}
