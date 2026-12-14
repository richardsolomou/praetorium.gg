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

type KeptPlan = { side: string; units: { id: string; models: DeploymentPlan['units'][number]['models'] }[] }

/**
 * `pickIds` names each pick, at its position, for as long as it stays in the list. A plan places picks by position,
 * and positions shift when a pick before them goes, so plans are kept against the ids and read back at the picks'
 * current positions: a removed pick's placement goes with it rather than passing to the pick that takes its place.
 */
export function useDeploymentPlans(pickIds: readonly string[]): DeploymentPlans {
  const kept = useRef({ byLayout: new Map<string, KeptPlan>(), last: null as PlannedLayout | null })
  return useMemo(
    () => ({
      last: () => kept.current.last,
      plan: (layoutId) => {
        const plan = kept.current.byLayout.get(layoutId)
        if (!plan) return undefined
        const units = plan.units.flatMap(({ id, models }) => {
          const pick = pickIds.indexOf(id)
          return pick < 0 ? [] : [{ pick, models }]
        })
        return { side: plan.side, units }
      },
      keep: (layout, plan) => {
        kept.current.last = layout
        const units = plan.units.flatMap(({ pick, models }) => {
          const id = pickIds[pick]
          return id === undefined ? [] : [{ id, models }]
        })
        kept.current.byLayout.set(layout.layoutId, { side: plan.side, units })
      },
    }),
    [pickIds],
  )
}
