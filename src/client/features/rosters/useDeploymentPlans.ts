import { queryOptions, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useMemo, useRef } from 'react'
import { toast } from 'sonner'
import type { DeploymentPlanSave, DeploymentPlan as SavedPlan } from '../../../contracts/deploymentPlans'
import {
  deleteDeploymentPlan,
  deploymentPlan,
  deploymentPlans,
  deploymentPlanUnits,
  lastPlannedLayout,
  saveDeploymentPlan,
} from '../../functions'
import { AFTER_WRITE } from '../../productSignals'
import { deploymentPlanKey, deploymentPlansKey, deploymentPlanUnitsKey, lastPlannedLayoutKey } from '../../queries'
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
  plan: (layout: PlannedLayout) => KeptBoard | undefined
  /** Makes the layout the one the planner reopens on, and keeps its board once the player has worked on it. */
  keep: (layout: PlannedLayout, board: KeptBoard | null) => void
}

/**
 * Which saved plan a board saves as: the plan's id, the name in its field, and the plan as it was opened, if it was one,
 * which says whether it's stale. Kept with the board, so the board and the plan it saves over never come apart.
 */
export type PlanIdentity = { planId: string; name: string; opened: SavedPlan | null }
export type KeptBoard = { plan: DeploymentPlan; identity: PlanIdentity }

const lastPlannedLayoutQuery = (rosterId: string) =>
  queryOptions({ queryKey: lastPlannedLayoutKey(rosterId), queryFn: () => lastPlannedLayout({ data: { rosterId } }) })

/**
 * `lineup` names the roster's units in pick order. A plan places picks by position, so a board's placements come back
 * only while the lineup is the one they were placed on: once a unit is added, removed or moved, a position may name
 * another unit, even an identical squad, and the board keeps its side but starts with nothing placed. Saving the
 * roster's setup keeps its lineup, and so its placements. A saved plan the board opened was saved on that lineup, so
 * once it changes the plan reads as stale, as the server will say on the next read, rather than quietly emptying.
 */
export function useDeploymentPlans(rosterId: string | undefined, planning: boolean, lineup: string): DeploymentPlans {
  const kept = useRef({ byLayout: new Map<string, KeptBoard & { lineup: string }>(), last: null as PlannedLayout | null })
  const boards = useMemo(
    () => ({
      last: () => kept.current.last,
      plan: (layout: PlannedLayout) => {
        const plan = kept.current.byLayout.get(plannedLayoutKey(layout))
        if (!plan) return undefined
        if (plan.lineup === lineup) return { plan: plan.plan, identity: plan.identity }
        const { opened } = plan.identity
        return {
          plan: { side: plan.plan.side, units: [] },
          identity: { ...plan.identity, opened: opened && { ...opened, unitsChanged: true } },
        }
      },
      keep: (layout: PlannedLayout, board: KeptBoard | null) => {
        kept.current.last = layout
        if (board) kept.current.byLayout.set(plannedLayoutKey(layout), { ...board, lineup })
      },
    }),
    [lineup],
  )
  // Read when the planner opens, so an editor that never plans asks nothing.
  const saved = useQuery({ ...lastPlannedLayoutQuery(rosterId ?? ''), enabled: Boolean(rosterId) && planning, retry: false })
  // A failed read reopens on the first step, like a roster never planned.
  const ready = !rosterId || saved.isFetched
  const savedLayout = saved.data
  return useMemo(
    () => ({ rosterId, ready, last: () => boards.last() ?? plannedLayoutOf(savedLayout), plan: boards.plan, keep: boards.keep }),
    [boards, rosterId, ready, savedLayout],
  )
}

/**
 * The fingerprint of the roster's units, read once the planner opens on a roster saved as the editor shows it, and held
 * while it stays open. Every save sends it back, so a save on units that changed elsewhere since is refused rather than
 * stored against units its placements weren't made on. Never refetched while open; read afresh on the next opening.
 */
export function usePlannedUnits(rosterId: string | undefined, synced: boolean) {
  return useQuery({
    queryKey: deploymentPlanUnitsKey(rosterId ?? ''),
    queryFn: () => deploymentPlanUnits({ data: { rosterId: rosterId ?? '' } }),
    enabled: Boolean(rosterId) && synced,
    staleTime: Infinity,
    gcTime: 0,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    retry: false,
  })
}

const savedPlansQuery = (rosterId: string, layoutId: string) =>
  queryOptions({ queryKey: deploymentPlansKey(rosterId, layoutId), queryFn: () => deploymentPlans({ data: { rosterId, layoutId } }) })

const savedPlanQuery = (id: string) => queryOptions({ queryKey: deploymentPlanKey(id), queryFn: () => deploymentPlan({ data: { id } }) })

/**
 * The newest saved plan for a roster on a planned layout, which a board the player hasn't worked on this session opens
 * with. Both reads are fresh: a cached copy can predate a save from this device or another, and the board never takes
 * a later answer once it's open. Ready once it's known whether there is one; a failed read opens an empty board.
 */
export function useNewestPlan(
  rosterId: string | undefined,
  layoutId: string,
  enabled: boolean,
): { ready: boolean; plan: SavedPlan | null } {
  const list = useQuery({
    ...savedPlansQuery(rosterId ?? '', layoutId),
    enabled: Boolean(rosterId) && enabled,
    staleTime: 0,
    retry: false,
  })
  const newest = list.isFetchedAfterMount ? list.data?.[0] : undefined
  const plan = useQuery({ ...savedPlanQuery(newest?.id ?? ''), enabled: Boolean(newest) && enabled, staleTime: 0, retry: false })
  if (!rosterId || !enabled) return { ready: true, plan: null }
  if (!list.isFetchedAfterMount) return { ready: false, plan: null }
  if (list.isError || !newest) return { ready: true, plan: null }
  if (!plan.isFetchedAfterMount) return { ready: false, plan: null }
  return { ready: true, plan: plan.isError ? null : (plan.data ?? null) }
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
