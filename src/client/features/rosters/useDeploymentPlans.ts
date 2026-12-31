import { queryOptions, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { type Dispatch, type SetStateAction, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { toast } from 'sonner'
import {
  type DeploymentPlanSave,
  type PlannedLayout,
  plannedLayoutKey,
  plannedLayoutOf,
  type DeploymentPlan as SavedPlan,
} from '../../../contracts/deploymentPlans'
import {
  deleteDeploymentPlan,
  deploymentPlan,
  deploymentPlans,
  deploymentPlanUnits,
  lastPlannedLayout,
  saveDeploymentPlan,
} from '../../functions'
import type { Deployment, TerrainLayout, TerrainTemplate } from '../../../contracts/terrain'
import { battlefieldDigest } from '../../../shared/battlefieldDigest'
import { AFTER_WRITE } from '../../productSignals'
import { deploymentPlanKey, deploymentPlansKey, deploymentPlanUnitsKey, lastPlannedLayoutKey } from '../../queries'
import { errorMessage } from '../../queryClient'
import type { DeploymentPlan } from '../reference/missions/DeploymentPlanner'
import type { KeyedPick } from './rosterPicks'

/**
 * A board's `pick` is the unit's position as they are when it's read or kept, while the boards keep each placement with
 * its unit; for a saved roster the last layout is the one it was last saved on until the player opens another.
 */
export type DeploymentPlans = {
  rosterId: string | undefined
  ready: boolean
  /** Who each of the roster's units is, in pick order; a new array whenever which units it holds changes. */
  units: readonly string[]
  last: () => PlannedLayout | null
  plan: (layout: PlannedLayout) => KeptBoard | undefined
  /** Makes the layout the one the planner reopens on, and keeps its board once the player has worked on it. */
  keep: (layout: PlannedLayout, board: KeptBoard | null) => void
}

/**
 * Kept with the board, so the board and the plan it saves over never come apart; `opened` is the plan as it was opened,
 * which says whether it's stale.
 */
export type PlanIdentity = { planId: string; name: string; opened: SavedPlan | null }
/**
 * `battlefield` is the fingerprint its placements were made on (`battlefieldDigest`), as a layout can be revised or a
 * device can draw an older download; null until the board knows the battlefield it draws.
 */
export type KeptBoard = { plan: DeploymentPlan; battlefield: string | null; identity: PlanIdentity }

const lastPlannedLayoutQuery = (rosterId: string) =>
  queryOptions({ queryKey: lastPlannedLayoutKey(rosterId), queryFn: () => lastPlannedLayout({ data: { rosterId } }) })

/** Who each of the roster's units is, in pick order. */
type Lineup = { takenIn: number; picks: readonly KeyedPick[]; units: readonly string[] }

/**
 * A pick's key names its unit between take-ins, which renumber: the editor's own setup save (`own`) of as many units
 * keeps the names by position, while a copy saved elsewhere names every unit afresh, as identical squads can't be told
 * apart.
 */
function lineupAfter(previous: Lineup | null, picks: readonly KeyedPick[], takenIn: number, own: boolean): Lineup {
  const fresh = (pick: KeyedPick) => `${takenIn}:${pick.key}`
  if (!previous) return { takenIn, picks, units: picks.map(fresh) }
  if (previous.takenIn === takenIn) {
    const named = new Map(previous.picks.map((pick, at) => [pick.key, previous.units[at]!]))
    return { takenIn, picks, units: picks.map((pick) => named.get(pick.key) ?? fresh(pick)) }
  }
  const kept = own && picks.length === previous.picks.length
  return { takenIn, picks, units: picks.map((pick, at) => (kept ? previous.units[at]! : fresh(pick))) }
}

/**
 * Each placement follows its unit or leaves with it, and a saved plan whose units changed reads as stale, as the server
 * will say on the next read, so Save can't write over it.
 */
function moved(board: KeptBoard, from: readonly string[], to: readonly string[]): KeptBoard {
  if (from === to || from.join('\n') === to.join('\n')) return board
  const { opened } = board.identity
  return {
    ...board,
    plan: {
      side: board.plan.side,
      units: board.plan.units.flatMap(({ pick, models }) => {
        const unit = from[pick]
        const at = unit === undefined ? -1 : to.indexOf(unit)
        return at < 0 ? [] : [{ pick: at, models }]
      }),
    },
    identity: opened ? { ...board.identity, opened: { ...opened, unitsChanged: true } } : board.identity,
  }
}

/**
 * Placements stay with their unit and never pass to one that takes its place; `ownSave` is called as the editor takes in
 * its own setup save, so the boards stay through it.
 */
export function useDeploymentPlans(
  rosterId: string | undefined,
  planning: boolean,
  picks: readonly KeyedPick[],
  takenIn: number,
): { plans: DeploymentPlans; ownSave: () => void } {
  const kept = useRef({ byLayout: new Map<string, { board: KeptBoard; units: readonly string[] }>(), last: null as PlannedLayout | null })
  const [own, setOwn] = useState(false)
  // Each lineup is worked out from the last, while rendering, so a take-in never reaches the planner unnamed.
  const [lineup, setLineup] = useState(() => lineupAfter(null, picks, takenIn, false))
  let current = lineup
  if (lineup.picks !== picks || lineup.takenIn !== takenIn) {
    current = lineupAfter(lineup, picks, takenIn, own)
    setLineup(current)
    if (own && lineup.takenIn !== takenIn) setOwn(false)
  }
  // Boards change only with the units, not with every edit to one of them.
  const named = current.units.join('\n')
  const boards = useMemo(() => {
    const units: readonly string[] = named ? named.split('\n') : []
    return {
      units,
      last: () => kept.current.last,
      plan: (layout: PlannedLayout) => {
        const found = kept.current.byLayout.get(plannedLayoutKey(layout))
        return found && moved(found.board, found.units, units)
      },
      keep: (layout: PlannedLayout, board: KeptBoard | null) => {
        kept.current.last = layout
        if (board) kept.current.byLayout.set(plannedLayoutKey(layout), { board, units })
      },
    }
  }, [named])
  // Read when the planner opens, so an editor that never plans asks nothing.
  const saved = useQuery({ ...lastPlannedLayoutQuery(rosterId ?? ''), enabled: Boolean(rosterId) && planning, retry: false })
  // A failed read reopens on the first step, like a roster never planned.
  const ready = !rosterId || saved.isFetched
  const savedLayout = saved.data
  const plans = useMemo(
    (): DeploymentPlans => ({
      rosterId,
      ready,
      units: boards.units,
      last: () => boards.last() ?? plannedLayoutOf(savedLayout),
      plan: boards.plan,
      keep: boards.keep,
    }),
    [boards, rosterId, ready, savedLayout],
  )
  const ownSave = useCallback(() => setOwn(true), [])
  return { plans, ownSave }
}

/** The placements a board shows on the battlefield it draws: none of those placed on another. */
function shownPlan(board: KeptBoard, drawn: string | undefined): DeploymentPlan {
  const shown = board.battlefield === null || board.battlefield === drawn
  return shown || !board.plan.units.length ? board.plan : { side: board.plan.side, units: [] }
}

/**
 * Placements made on another battlefield than the one drawn (`drawn`) are held as `hidden` and return if it is drawn
 * again, while placing a unit drops them; the roster's units can change while the board is open, and each placement then
 * follows its unit.
 */
export function useBoardPlan(
  plans: DeploymentPlans,
  planned: PlannedLayout,
  initial: () => KeptBoard,
  workedBefore: boolean,
  drawn: string | undefined,
) {
  const [held, setHeld] = useState(() => ({ units: plans.units, board: initial(), worked: workedBefore }))
  let current = held
  const unplaced = held.board.battlefield === null && drawn !== undefined
  if (held.units !== plans.units || unplaced) {
    const board = moved(held.board, held.units, plans.units)
    current = { ...held, units: plans.units, board: unplaced ? { ...board, battlefield: drawn } : board }
    setHeld(current)
  }
  // Kept only once worked on, so a board opened after a failed read still takes the newest plan next time.
  useEffect(() => plans.keep(planned, current.worked ? current.board : null), [plans, planned, current])
  const setPlan = useCallback<Dispatch<SetStateAction<DeploymentPlan>>>(
    (next) =>
      setHeld((was) => {
        const plan = typeof next === 'function' ? next(shownPlan(was.board, drawn)) : next
        // A placement made before the battlefield on screen has a fingerprint would carry none, or that of the geometry
        // drawn before; clearing places nothing, so it goes ahead.
        if (drawn === undefined && plan.units.length) return was
        return { ...was, worked: true, board: { ...was.board, plan, battlefield: drawn ?? null } }
      }),
    [drawn],
  )
  /** Puts a saved plan's placements on the board, with the battlefield they were placed on. */
  const openPlan = useCallback(
    (plan: DeploymentPlan, battlefield: string | null) =>
      setHeld((was) => ({ ...was, worked: true, board: { ...was.board, plan, battlefield } })),
    [],
  )
  const setIdentity = useCallback(
    (next: (identity: PlanIdentity) => PlanIdentity) =>
      setHeld((was) => ({ ...was, worked: true, board: { ...was.board, identity: next(was.board.identity) } })),
    [],
  )
  const { board } = current
  const plan = useMemo(() => shownPlan(board, drawn), [board, drawn])
  // While the fingerprint is worked out the board shows nothing, but nothing counts as placed on another battlefield yet.
  return { plan, identity: board.identity, hidden: drawn !== undefined && plan !== board.plan, setPlan, openPlan, setIdentity }
}

/**
 * Read once on opening and sent with every save, so a save on units that changed elsewhere since is refused rather than
 * stored against units its placements weren't made on.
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
 * Both reads are fresh, since a cached copy can predate a save and the board never takes a later answer once it's open;
 * a failed read opens an empty board.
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

/** A save is never queued on the device, so a failed one says why and the board stays as it is. */
export function useSavedPlans(rosterId: string | undefined, layoutId: string) {
  const queryClient = useQueryClient()
  const refresh = () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: ['deployment-plans'] }, AFTER_WRITE),
      queryClient.invalidateQueries({ queryKey: ['deployment-plan'] }, AFTER_WRITE),
    ])
  return {
    list: useQuery({ ...savedPlansQuery(rosterId ?? '', layoutId), enabled: Boolean(rosterId) }),
    save: useMutation({
      mutationFn: (plan: DeploymentPlanSave) => saveDeploymentPlan({ data: plan }),
      onSuccess: () => toast.success('Plan saved.'),
      onError: (error) => toast.error(errorMessage(error)),
      onSettled: refresh,
    }),
    remove: useMutation({ mutationFn: (id: string) => deleteDeploymentPlan({ data: { id } }), onSettled: refresh }),
    /** The list refreshes beside the plan, so its rows say as the opened plan does whether the roster's units changed. */
    open: (id: string) => {
      void queryClient.invalidateQueries({ queryKey: deploymentPlansKey(rosterId ?? '', layoutId) })
      return queryClient.query({ ...savedPlanQuery(id), staleTime: 0 })
    },
  }
}

/**
 * Every save sends it so the server can tell the models were placed on the layout it serves; undefined while a replaced
 * terrain or deployment is fingerprinted, never the one before it, and `known` once any has been, so the board waits for
 * the first alone.
 */
export function useDrawnBattlefield(layout: TerrainLayout, deployment: Deployment | undefined, templates: readonly TerrainTemplate[]) {
  const [worked, setWorked] = useState<{
    layout: TerrainLayout
    deployment: Deployment | undefined
    templates: readonly TerrainTemplate[]
    digest: string
  }>()
  useEffect(() => {
    let current = true
    void battlefieldDigest(layout, deployment, templates).then((digest) => {
      if (current) setWorked({ layout, deployment, templates, digest })
    })
    return () => {
      current = false
    }
  }, [layout, deployment, templates])
  const drawn = worked?.layout === layout && worked.deployment === deployment && worked.templates === templates ? worked.digest : undefined
  return { drawn, known: worked !== undefined }
}
