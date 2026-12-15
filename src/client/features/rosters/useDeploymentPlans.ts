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
 * The edited roster's deployment boards while the editor is open, one per planned layout, and the layout it was last
 * planned on, which the planner reopens on. A roster saved to a signed-in player's account also has saved plans: there
 * the last layout is the one it was last saved on until the player opens another.
 *
 * A board's `pick` is the unit's position in the roster's units as they are when it's read or kept; the boards keep each
 * placement with the unit it was placed on, so it follows that unit as others are added, removed or moved.
 */
export type DeploymentPlans = {
  /** The saved roster whose plans can be saved, or none for a draft, a guest or a visitor. */
  rosterId: string | undefined
  /** Whether the last planned layout is known yet. */
  ready: boolean
  /** Who each of the roster's units is, in pick order; a new array whenever which units it holds changes. */
  units: readonly string[]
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
/**
 * A board with the fingerprint of the battlefield its placements were placed on (`battlefieldDigest`), so they stand on
 * it only while it draws that one: a layout can be revised while the editor keeps the board, and a device can draw an
 * older download until the current reference lands. Null until the board knows the battlefield it draws.
 */
export type KeptBoard = { plan: DeploymentPlan; battlefield: string | null; identity: PlanIdentity }

const lastPlannedLayoutQuery = (rosterId: string) =>
  queryOptions({ queryKey: lastPlannedLayoutKey(rosterId), queryFn: () => lastPlannedLayout({ data: { rosterId } }) })

/** Who each of the roster's units is, in pick order. */
type Lineup = { takenIn: number; picks: readonly KeyedPick[]; units: readonly string[] }

/**
 * Names each of the roster's units for as long as it stays in the editor. A pick's key does that between take-ins: keys
 * only move forward, so a squad added in place of a deleted one, even an identical copy, is never mistaken for it. A
 * take-in (`takenIn`) numbers the keys afresh. Where it's the editor's own setup save (`own`) of as many units, each
 * keeps its name, as the save kept the units in their places. A copy saved elsewhere names every unit afresh: two
 * identical squads read alike, so nothing in it says which unit stands where, and its placements start over.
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
 * A board kept on one lineup (`from`, the units' names in pick order), read on another. Each placement follows its unit
 * or leaves with it. A saved plan the board opened or saved was saved on the units it was kept on, so once they change
 * it reads as stale, as the server will say on the next read, and Save can't write over it.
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
 * The roster's boards keep each placement with the unit it was placed on rather than its position, so a placement stays
 * with its unit as others are added, removed or moved, and leaves with it: never passing to the unit that takes its
 * place, even an identical squad. `ownSave` is called as the editor takes in its own setup save, so the boards stay
 * through it.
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
 * The open board for one layout, with the saved plan it saves as, kept with the roster's boards once the player works on
 * it. The roster's units can change while it's open, as when the editor takes in a copy saved in another tab: the board
 * is then read on the new units, so each placement stays with its unit or leaves with it.
 *
 * The board shows its placements only on the battlefield they were placed on (`drawn`, the one it draws now). Those
 * placed on another stay held, `hidden`, and stand on the board again if it draws theirs once more, as when the current
 * reference lands after an older download answered. Placing or moving a unit places the board as it shows on the
 * battlefield drawn, so the held ones go; until that one's fingerprint is worked out, nothing is placed.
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
  // Opening a layout makes it the one the roster reopens on, before anything is placed. A board is kept only once worked
  // on, so one opened after a failed read still takes the newest plan next time.
  useEffect(() => plans.keep(planned, current.worked ? current.board : null), [plans, planned, current])
  const setPlan = useCallback<Dispatch<SetStateAction<DeploymentPlan>>>(
    (next) =>
      setHeld((was) => {
        const plan = typeof next === 'function' ? next(shownPlan(was.board, drawn)) : next
        // Until the battlefield on screen has a fingerprint, nothing is placed: a placement would carry none, or the
        // fingerprint of the geometry drawn before. Clearing the board places nothing, so it goes ahead.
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
  // While the fingerprint for the geometry on screen is worked out, the board shows nothing, but nothing counts as placed
  // on another battlefield yet.
  return { plan, identity: board.identity, hidden: drawn !== undefined && plan !== board.plan, setPlan, openPlan, setIdentity }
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

/**
 * The fingerprint of the battlefield the board draws (`battlefieldDigest`), which every save sends so the server can tell
 * the models were placed on the layout it serves. Terrain and deployments are read apart, and either can be replaced
 * while the board is open, as when the current reference lands after an older download answered: it's worked out again
 * then. Undefined until the one for the geometry on screen is worked out, never the one before it, so nothing placed on
 * the new geometry carries the old fingerprint. `known` once any has been, so the board can wait for the first alone.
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
