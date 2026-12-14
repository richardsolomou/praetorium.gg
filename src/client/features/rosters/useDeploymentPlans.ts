import { queryOptions, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { toast } from 'sonner'
import type { DeploymentPlanSave, DeploymentPlan as SavedPlan } from '../../../contracts/deploymentPlans'
import { deleteDeploymentPlan, deploymentPlan, deploymentPlans, lastPlannedLayout, saveDeploymentPlan } from '../../functions'
import { AFTER_WRITE } from '../../productSignals'
import { deploymentPlanKey, deploymentPlansKey, lastPlannedLayoutKey } from '../../queries'
import { errorMessage } from '../../queryClient'
import type { DeploymentPlan } from '../reference/missions/DeploymentPlanner'

/** A layout a roster was planned on, with the pairing it was chosen from. */
export type PlannedLayout = { packId: string; you: string; opponent: string; layoutId: string }

/**
 * Where a roster's plans on a layout are saved: the pairing and the layout together, since one terrain layout serves
 * several pairings and deployments. Each part is encoded so the key reads back into the same four.
 */
export const plannedLayoutKey = ({ packId, you, opponent, layoutId }: PlannedLayout) =>
  [packId, you, opponent, layoutId].map(encodeURIComponent).join('/')

export function plannedLayoutOf(key: string | null | undefined): PlannedLayout | null {
  const parts = key?.split('/')
  if (parts?.length !== 4 || parts.some((part) => !part)) return null
  try {
    const [packId, you, opponent, layoutId] = parts.map(decodeURIComponent) as [string, string, string, string]
    return { packId, you, opponent, layoutId }
  } catch {
    return null
  }
}

/**
 * The edited roster's deployment boards while the editor is open, one per planned layout, and the layout it was last
 * planned on, which the planner reopens on. A roster saved to a signed-in player's account also has saved plans: there
 * the last layout is the one it was last saved on until the player opens another.
 */
export type DeploymentPlans = {
  /** The saved roster whose plans can be saved, or none for a draft, a guest or a visitor. */
  rosterId: string | undefined
  /** Whether the last planned layout is known yet. */
  ready: boolean
  last: () => PlannedLayout | null
  plan: (layout: PlannedLayout) => DeploymentPlan | undefined
  keep: (layout: PlannedLayout, plan: DeploymentPlan) => void
}

const lastPlannedLayoutQuery = (rosterId: string) =>
  queryOptions({ queryKey: lastPlannedLayoutKey(rosterId), queryFn: () => lastPlannedLayout({ data: { rosterId } }) })

export function useDeploymentPlans(rosterId: string | undefined, planning: boolean): DeploymentPlans {
  const [boards] = useState(() => {
    const byLayout = new Map<string, DeploymentPlan>()
    let last: PlannedLayout | null = null
    return {
      last: () => last,
      plan: (layout: PlannedLayout) => byLayout.get(plannedLayoutKey(layout)),
      keep: (layout: PlannedLayout, plan: DeploymentPlan) => {
        last = layout
        byLayout.set(plannedLayoutKey(layout), plan)
      },
    }
  })
  // Read when the planner opens, so an editor that never plans asks nothing.
  const saved = useQuery({ ...lastPlannedLayoutQuery(rosterId ?? ''), enabled: Boolean(rosterId) && planning, retry: false })
  return {
    rosterId,
    // A failed read reopens on the first step, like a roster never planned.
    ready: !rosterId || saved.isFetched,
    last: () => boards.last() ?? plannedLayoutOf(saved.data),
    plan: boards.plan,
    keep: boards.keep,
  }
}

const savedPlansQuery = (rosterId: string, layoutId: string) =>
  queryOptions({ queryKey: deploymentPlansKey(rosterId, layoutId), queryFn: () => deploymentPlans({ data: { rosterId, layoutId } }) })

const savedPlanQuery = (id: string) => queryOptions({ queryKey: deploymentPlanKey(id), queryFn: () => deploymentPlan({ data: { id } }) })

/**
 * The newest saved plan for a roster on a planned layout, read fresh, which a board the player hasn't touched this
 * session opens with. Ready once it's known whether there is one; a failed read opens an empty board.
 */
export function useNewestPlan(
  rosterId: string | undefined,
  layoutId: string,
  enabled: boolean,
): { ready: boolean; plan: SavedPlan | null } {
  const list = useQuery({ ...savedPlansQuery(rosterId ?? '', layoutId), enabled: Boolean(rosterId) && enabled })
  const newest = list.data?.[0]
  const plan = useQuery({ ...savedPlanQuery(newest?.id ?? ''), enabled: Boolean(newest) && enabled, staleTime: 0, retry: false })
  if (!rosterId || !enabled) return { ready: true, plan: null }
  if (list.isError || (list.data && !newest) || plan.isError) return { ready: true, plan: null }
  return { ready: Boolean(plan.data), plan: plan.data ?? null }
}

/**
 * The player's saved plans for a roster on a planned layout, with Save, Delete and open. Plans need a connection: a save
 * is never queued on the device, so a failed one says why and the board stays as it is.
 */
export function useSavedPlans(rosterId: string, layoutId: string) {
  const queryClient = useQueryClient()
  const refresh = () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: ['deployment-plans'] }, AFTER_WRITE),
      queryClient.invalidateQueries({ queryKey: ['deployment-plan'] }, AFTER_WRITE),
    ])
  return {
    list: useQuery(savedPlansQuery(rosterId, layoutId)),
    save: useMutation({
      mutationFn: (plan: DeploymentPlanSave) => saveDeploymentPlan({ data: plan }),
      onSuccess: () => toast.success('Plan saved.'),
      onError: (error) => toast.error(errorMessage(error)),
      onSettled: refresh,
    }),
    remove: useMutation({ mutationFn: (id: string) => deleteDeploymentPlan({ data: { id } }), onSettled: refresh }),
    /**
     * A plan with its placements, read fresh so it opens as it was last saved. The list refreshes beside it: the roster's
     * units may have changed since it loaded, and its rows should say so as the opened plan does.
     */
    open: (id: string) => {
      void queryClient.invalidateQueries({ queryKey: deploymentPlansKey(rosterId, layoutId) })
      return queryClient.query({ ...savedPlanQuery(id), staleTime: 0 })
    },
  }
}
