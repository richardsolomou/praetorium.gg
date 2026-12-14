import { useState } from 'react'
import type { DeploymentPlan } from '../reference/missions/DeploymentPlanner'

/** A layout a roster was planned on, with the pairing it was chosen from. */
export type PlannedLayout = { packId: string; you: string; opponent: string; layoutId: string }

/**
 * The edited roster's deployment plans, one per layout, and the layout it was last planned on, which the planner
 * reopens on. For now they live in memory while the editor is open; a saved store answers the same three calls.
 */
export type DeploymentPlans = {
  last: () => PlannedLayout | null
  plan: (layoutId: string) => DeploymentPlan | undefined
  keep: (layout: PlannedLayout, plan: DeploymentPlan) => void
}

export function useDeploymentPlans(): DeploymentPlans {
  const [plans] = useState((): DeploymentPlans => {
    const byLayout = new Map<string, DeploymentPlan>()
    let last: PlannedLayout | null = null
    return {
      last: () => last,
      plan: (layoutId) => byLayout.get(layoutId),
      keep: (layout, plan) => {
        last = layout
        byLayout.set(layout.layoutId, plan)
      },
    }
  })
  return plans
}
