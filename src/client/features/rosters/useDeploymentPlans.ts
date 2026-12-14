import { useMemo, useRef } from 'react'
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

/**
 * `lineup` names the roster's units in pick order. A plan places picks by position, so its placements come back only
 * while the lineup is the one they were placed on: once a unit is added, removed or moved, a position may name another
 * unit, even an identical squad, and the plan keeps its side but starts with nothing placed. Saving the roster's setup
 * keeps its lineup, and so its placements.
 */
export function useDeploymentPlans(lineup: string): DeploymentPlans {
  const kept = useRef({ byLayout: new Map<string, DeploymentPlan & { lineup: string }>(), last: null as PlannedLayout | null })
  return useMemo(
    () => ({
      last: () => kept.current.last,
      plan: (layoutId) => {
        const plan = kept.current.byLayout.get(layoutId)
        if (!plan) return undefined
        return { side: plan.side, units: plan.lineup === lineup ? plan.units : [] }
      },
      keep: (layout, plan) => {
        kept.current.last = layout
        kept.current.byLayout.set(layout.layoutId, { ...plan, lineup })
      },
    }),
    [lineup],
  )
}
