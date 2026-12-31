import { queryOptions, useQuery, useQueryClient } from '@tanstack/react-query'
import { type SetStateAction, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { type PlannedLayout, plannedLayoutKey, plannedLayoutOf, type DeploymentPlan as SavedPlan } from '../../../contracts/deploymentPlans'
import { deploymentPlan, lastPlannedLayout, saveDeploymentPlan } from '../../functions'
import type { Deployment, TerrainLayout, TerrainTemplate } from '../../../contracts/terrain'
import { battlefieldDigest } from '../../../shared/battlefieldDigest'
import { deploymentPlanKey, lastPlannedLayoutKey } from '../../queries'
import type { DeploymentPlan } from '../reference/missions/DeploymentPlanner'
import { followUnits, unitIdentities, type UnitIdentity } from '../reference/missions/deploymentPlans'
import { createPlanAutosave, type PlanAutosave } from './planAutosave'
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
  autosave: PlanAutosave
}

/**
 * `battlefield` is the fingerprint its placements were made on (`battlefieldDigest`), as a layout can be revised or a
 * device can draw an older download; null until the board knows the battlefield it draws. `apart` from the saved plan, which couldn't
 * be read, it is never saved over it. `edit` stands for the player's last change, which alone is saved.
 */
export type KeptBoard = { plan: DeploymentPlan; battlefield: string | null; apart: boolean; edit?: object }

const lastPlannedLayoutQuery = (rosterId: string) =>
  queryOptions({ queryKey: lastPlannedLayoutKey(rosterId), queryFn: () => lastPlannedLayout({ data: { rosterId } }) })

/**
 * Who each of the roster's units is, in pick order: a name of its own, then its build and datasheet. `copy` counts the copies of the roster taken
 * in from elsewhere, and starts each name.
 */
type Lineup = { takenIn: number; copy: number; picks: readonly KeyedPick[]; units: readonly string[] }

/**
 * A pick's key names its unit between take-ins, which renumber: the editor's own setup save (`own`) of as many units
 * keeps the names by position, while a copy saved elsewhere names every unit afresh, as identical squads can't be told
 * apart.
 */
function lineupAfter(previous: Lineup | null, picks: readonly KeyedPick[], takenIn: number, own: boolean): Lineup {
  const kept = own && picks.length === previous?.picks.length
  const copy = !previous ? 0 : previous.takenIn === takenIn || kept ? previous.copy : previous.copy + 1
  const fresh = (pick: KeyedPick) => {
    const [{ build, entry }] = unitIdentities([pick]) as [UnitIdentity]
    return `${copy}/${takenIn}:${pick.key} ${build} ${entry}`
  }
  if (!previous) return { takenIn, copy, picks, units: picks.map(fresh) }
  if (previous.takenIn === takenIn) {
    const named = new Map(previous.picks.map((pick, at) => [pick.key, previous.units[at]!]))
    return { takenIn, copy, picks, units: picks.map((pick) => named.get(pick.key) ?? fresh(pick)) }
  }
  return { takenIn, copy, picks, units: picks.map((pick, at) => (kept ? previous.units[at]! : fresh(pick))) }
}

const identityOf = (unit: string): UnitIdentity => {
  const [, build, ...entry] = unit.split(' ')
  return { build: build!, entry: entry.join(' ') }
}
const copyOf = (units: readonly string[]) => units[0]?.split('/', 1)[0]

/**
 * Each placement follows its unit or leaves with it. A copy of the roster saved elsewhere names every unit afresh, so there they follow
 * their builds and datasheets.
 */
function moved(board: KeptBoard, from: readonly string[], to: readonly string[]): KeptBoard {
  if (from === to || from.join('\n') === to.join('\n')) return board
  const placed = board.plan.units.flatMap((each) => {
    const unit = from[each.pick]
    return unit === undefined ? [] : [{ unit, placement: { ...each, ...identityOf(unit) } }]
  })
  const units =
    copyOf(from) === copyOf(to)
      ? placed.flatMap(({ unit, placement }) => (to.includes(unit) ? [{ ...placement, pick: to.indexOf(unit) }] : []))
      : followUnits(
          placed.map(({ placement }) => placement),
          to.map(identityOf),
        )
  return { ...board, plan: { side: board.plan.side, units } }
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
  const queryClient = useQueryClient()
  const [autosave] = useState(() =>
    createPlanAutosave(async (plan) => {
      await saveDeploymentPlan({ data: plan })
      // The open board is newer than any read of it, so what is on screen reads nothing back.
      void queryClient.invalidateQueries({ queryKey: ['deployment-plans'], refetchType: 'none' })
    }),
  )
  useEffect(() => {
    const leaving = () => document.visibilityState === 'hidden' && autosave.flush()
    // A page that goes with a change unsaved loses it, so the browser asks first.
    const unloading = (event: BeforeUnloadEvent) => {
      if (!autosave.pending()) return
      autosave.flush()
      event.preventDefault()
      // oxlint-disable-next-line typescript/no-deprecated -- Chrome before 119, inside the build target, asks only when this is set.
      event.returnValue = true
    }
    document.addEventListener('visibilitychange', leaving)
    window.addEventListener('beforeunload', unloading)
    window.addEventListener('online', autosave.retry)
    return () => {
      document.removeEventListener('visibilitychange', leaving)
      window.removeEventListener('beforeunload', unloading)
      window.removeEventListener('online', autosave.retry)
      autosave.flush()
    }
  }, [autosave])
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
      autosave,
    }),
    [boards, rosterId, ready, savedLayout, autosave],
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
  // Kept only once worked on, so any other board takes the saved plan again next time.
  useEffect(() => plans.keep(planned, current.worked ? current.board : null), [plans, planned, current])
  /** `tidied` is a change the player didn't make, which alone neither keeps nor saves the board. */
  const setPlan = useCallback(
    (next: SetStateAction<DeploymentPlan>, tidied = false) =>
      setHeld((was) => {
        const plan = typeof next === 'function' ? next(shownPlan(was.board, drawn)) : next
        // A placement made before the battlefield on screen has a fingerprint would carry none, or that of the geometry
        // drawn before; clearing places nothing, so it goes ahead.
        if (drawn === undefined && plan.units.length) return was
        const board = { ...was.board, plan, battlefield: drawn ?? null }
        return tidied ? { ...was, board } : { ...was, worked: true, board: { ...board, edit: {} } }
      }),
    [drawn],
  )
  const { board } = current
  const plan = useMemo(() => shownPlan(board, drawn), [board, drawn])
  // While the fingerprint is worked out the board shows nothing, but nothing counts as placed on another battlefield yet.
  return { plan, worked: current.worked, edit: board.edit, hidden: drawn !== undefined && plan !== board.plan, setPlan }
}

/**
 * Read afresh, since a cached copy can predate a save and the board never takes a later answer once it's open. One that `failed` is not
 * an empty layout: a board opened in its place could be saved over it.
 */
export function useSavedPlan(rosterId: string | undefined, layoutId: string, enabled: boolean) {
  const read = useQuery({
    queryKey: deploymentPlanKey(rosterId ?? '', layoutId),
    queryFn: () => deploymentPlan({ data: { rosterId: rosterId ?? '', layoutId } }),
    enabled: Boolean(rosterId) && enabled,
    staleTime: 0,
    retry: false,
  })
  // The first answer stays: a later read, or one that fails, never takes the board from under the player.
  const [answer, setAnswer] = useState<{ plan: SavedPlan | null } | null>(null)
  if (!answer && read.isSuccess && read.isFetchedAfterMount) setAnswer({ plan: read.data })
  const asked = Boolean(rosterId) && enabled
  return {
    ready: !asked || answer !== null,
    plan: answer?.plan ?? null,
    failed: asked && !answer && read.isError,
    retry: () => void read.refetch(),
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
