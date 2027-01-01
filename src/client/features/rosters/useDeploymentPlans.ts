import { queryOptions, useQuery, useQueryClient } from '@tanstack/react-query'
import { type SetStateAction, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  nothingPlaced,
  type PlannedLayout,
  plannedLayoutKey,
  plannedLayoutOf,
  type DeploymentPlan as SavedPlan,
} from '../../../contracts/deploymentPlans'
import { deploymentPlan, lastPlannedLayout } from '../../functions'
import type { Deployment, TerrainLayout, TerrainTemplate } from '../../../contracts/terrain'
import { battlefieldDigest } from '../../../shared/battlefieldDigest'
import { deploymentPlanKey, lastPlannedLayoutKey } from '../../queries'
import type { DeploymentPlan } from '../reference/missions/DeploymentPlanner'
import { followUnits, unitIdentities, unitsAfter } from '../reference/missions/deploymentPlans'
import { type PlanAutosave, planAutosaveOf } from './planAutosave'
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
 * Who each of the roster's units is, in pick order: a name of its own, then what it is now (`unitIdentities`). `copy` counts the copies
 * of the roster taken in from elsewhere, and starts each name.
 */
type Lineup = { takenIn: number; copy: number; picks: readonly KeyedPick[]; units: readonly string[] }

const nameOf = (unit: string) => unit.slice(0, unit.indexOf(' '))
const identityOf = (unit: string) => unit.slice(unit.indexOf(' ') + 1)
const copyOf = (units: readonly string[]) => units[0]?.split('/', 1)[0]

/**
 * A pick's key names its unit between take-ins, which renumber: the editor's own setup save (`own`) of as many units
 * keeps the names by position, while a copy saved elsewhere names every unit afresh.
 */
function lineupAfter(previous: Lineup | null, picks: readonly KeyedPick[], takenIn: number, own: boolean): Lineup {
  const kept = own && picks.length === previous?.picks.length
  const copy = !previous ? 0 : previous.takenIn === takenIn || kept ? previous.copy : previous.copy + 1
  const named =
    previous?.takenIn === takenIn ? new Map(previous.picks.map((pick, at) => [pick.key, nameOf(previous.units[at]!)])) : undefined
  const names = picks.map((pick, at) =>
    previous && kept && !named ? nameOf(previous.units[at]!) : (named?.get(pick.key) ?? `${copy}/${takenIn}:${pick.key}`),
  )
  return { takenIn, copy, picks, units: unitIdentities(picks).map((identity, at) => `${names[at]} ${identity}`) }
}

/**
 * Each placement follows its unit or leaves with it. A copy of the roster saved elsewhere names every unit afresh, so there they follow
 * what each unit is.
 */
function moved(board: KeptBoard, from: readonly string[], to: readonly string[]): KeptBoard {
  if (from === to) return board
  const [before, now] = [from.map(nameOf), to.map(nameOf)]
  if (before.join('\n') === now.join('\n')) return board
  const after =
    copyOf(from) === copyOf(to)
      ? new Map(before.map((name, at) => [at, now.indexOf(name)]))
      : unitsAfter(from.map(identityOf), to.map(identityOf))
  const units = board.plan.units.flatMap((unit) => {
    const pick = after.get(unit.pick) ?? -1
    return pick < 0 ? [] : [{ ...unit, pick }]
  })
  return { ...board, plan: { ...board.plan, units } }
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
  const queryClient = useQueryClient()
  const [autosave] = useState(() => planAutosaveOf(queryClient))
  useEffect(() => {
    // One that failed as the player left, or was held through a sign-out, is tried again as they come back.
    autosave.retry()
    return autosave.flush
  }, [autosave])
  // Boards change only with the units, not with every edit to one of them.
  const named = current.units.join('\n')
  const boards = useMemo(() => {
    const units: readonly string[] = named ? named.split('\n') : []
    return {
      units,
      last: () => kept.current.last,
      plan: (layout: PlannedLayout) => {
        const found = kept.current.byLayout.get(plannedLayoutKey(layout))
        if (found) return moved(found.board, found.units, units)
        // Changed before the player last left the roster, and still to be saved.
        const waiting = rosterId ? autosave.waiting(rosterId, plannedLayoutKey(layout)) : null
        if (!waiting) return undefined
        const { side, placements, layoutFingerprint } = waiting.plan
        const { lineup: _lineup, ...placed } = placements
        const plan = { ...placed, side, units: followUnits(placements, units.map(identityOf)) }
        return { plan, battlefield: layoutFingerprint, apart: false, edit: waiting.edit }
      },
      keep: (layout: PlannedLayout, board: KeptBoard | null) => {
        kept.current.last = layout
        if (board) kept.current.byLayout.set(plannedLayoutKey(layout), { board, units })
      },
    }
  }, [named, rosterId, autosave])
  // Every board follows each change as it comes, open or not, as what a unit is can only be told from the lineup just before.
  useEffect(() => {
    const { byLayout } = kept.current
    for (const [layout, { board, units }] of byLayout)
      byLayout.set(layout, { board: moved(board, units, boards.units), units: boards.units })
  }, [boards])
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
  return shown || nothingPlaced(board.plan) ? board.plan : { side: board.plan.side, units: [] }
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
        if (drawn === undefined && !nothingPlaced(plan)) return was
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
