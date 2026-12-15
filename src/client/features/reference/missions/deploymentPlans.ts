import type { DeploymentPlan } from '../../../../contracts/deploymentPlans'
import type { PlannerUnit } from './useRosterBases'

/** Whether a saved plan still places its roster: `unknown` while a unit's bases load or couldn't be read. */
export type PlanFit = 'fits' | 'stale' | 'unknown'

/**
 * A plan fits only while its roster's units are those it was saved on (the server's `unitsChanged`), and each unit it
 * placed still expands to the same bases in the same order. A catalogue update can change a pick's bases while the
 * stored units stay the same, so the server's check alone can't tell. A stale plan is never remapped: the player makes
 * a new one.
 */
export function planFit(plan: Pick<DeploymentPlan, 'unitsChanged' | 'placements'>, units: readonly PlannerUnit[]): PlanFit {
  if (plan.unitsChanged) return 'stale'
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

/** Whether a saved plan was placed on the battlefield the board draws: `unknown` where neither the server nor the device can tell. */
export type LayoutFit = 'same' | 'changed' | 'unknown'

/**
 * A plan was placed on another battlefield once the server says its layout changed since, or the board drawn here isn't
 * the one it was saved on (`drawn`, the board's `battlefieldDigest`), as on a device holding an older download. A plan
 * on another battlefield never puts its models on this one: they may stand outside its zones or inside its terrain.
 */
export function layoutFit(plan: Pick<DeploymentPlan, 'layoutChanged' | 'layoutFingerprint'>, drawn: string | undefined): LayoutFit {
  if (plan.layoutChanged) return 'changed'
  if (plan.layoutFingerprint && drawn) return plan.layoutFingerprint === drawn ? 'same' : 'changed'
  return plan.layoutChanged === false ? 'same' : 'unknown'
}
