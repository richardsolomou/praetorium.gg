import { type Dispatch, type SetStateAction, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { DeploymentPlan } from '../reference/missions/DeploymentPlanner'
import type { KeyedPick } from './rosterPicks'

/** A layout a roster was planned on, with the pairing it was chosen from. */
export type PlannedLayout = { packId: string; you: string; opponent: string; layoutId: string }

/**
 * The edited roster's deployment plans, one per layout, and the layout it was last planned on, which the planner
 * reopens on. For now they live in memory while the editor is open; a saved store answers the same three calls.
 *
 * A plan's `pick` is the unit's position in the roster's units as they are when it's read or kept: each set of plans is
 * bound to one lineup, and a new set comes with every change to which units the roster holds.
 */
export type DeploymentPlans = {
  last: () => PlannedLayout | null
  plan: (layoutId: string) => DeploymentPlan | undefined
  keep: (layout: PlannedLayout, plan: DeploymentPlan) => void
}

type Kept = { side: string; units: { unit: string; models: DeploymentPlan['units'][number]['models'] }[] }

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
 * Plans keep each placement with the unit it was placed on rather than its position, so a placement stays with its unit
 * as others are added, removed or moved, and leaves with it: never passing to the unit that takes its place.
 * `ownSave` is called as the editor takes in its own setup save, so the placements stay through it.
 */
export function useDeploymentPlans(picks: readonly KeyedPick[], takenIn: number): { plans: DeploymentPlans; ownSave: () => void } {
  const kept = useRef({ byLayout: new Map<string, Kept>(), last: null as PlannedLayout | null })
  const [own, setOwn] = useState(false)
  // Each lineup is worked out from the last, while rendering, so a take-in never reaches the planner unnamed.
  const [lineup, setLineup] = useState(() => lineupAfter(null, picks, takenIn, false))
  let current = lineup
  if (lineup.picks !== picks || lineup.takenIn !== takenIn) {
    current = lineupAfter(lineup, picks, takenIn, own)
    setLineup(current)
    if (own && lineup.takenIn !== takenIn) setOwn(false)
  }
  // Plans change only with the units, not with every edit to one of them.
  const named = current.units.join('\n')
  const plans = useMemo((): DeploymentPlans => {
    const ids = named ? named.split('\n') : []
    return {
      last: () => kept.current.last,
      plan: (layoutId) => {
        const plan = kept.current.byLayout.get(layoutId)
        if (!plan) return undefined
        return {
          side: plan.side,
          units: plan.units.flatMap(({ unit, models }) => {
            const pick = ids.indexOf(unit)
            return pick < 0 ? [] : [{ pick, models }]
          }),
        }
      },
      keep: (layout, plan) => {
        kept.current.last = layout
        kept.current.byLayout.set(layout.layoutId, {
          side: plan.side,
          units: plan.units.flatMap(({ pick, models }) => {
            const unit = ids[pick]
            return unit === undefined ? [] : [{ unit, models }]
          }),
        })
      },
    }
  }, [named])
  const ownSave = useCallback(() => setOwn(true), [])
  return { plans, ownSave }
}

/**
 * The open board's plan for one layout, kept with the roster's plans as the player changes it. The roster's units can
 * change while it's open, as when the editor takes in a copy saved in another tab: the board's plan is then kept on the
 * units it was made on and read back on the new ones, so each placement stays with its unit or leaves with it.
 */
export function useBoardPlan(
  plans: DeploymentPlans,
  planned: PlannedLayout,
  side: string,
): [DeploymentPlan, Dispatch<SetStateAction<DeploymentPlan>>] {
  const [board, setBoard] = useState(() => ({ plans, plan: plans.plan(planned.layoutId) ?? { side, units: [] } }))
  let current = board
  if (board.plans !== plans) {
    board.plans.keep(planned, board.plan)
    current = { plans, plan: plans.plan(planned.layoutId) ?? { side: board.plan.side, units: [] } }
    setBoard(current)
  }
  // Opening a layout makes it the one the roster reopens on, before anything is placed. Kept with the plans it was
  // read from, so a plan is never kept against units it wasn't placed on.
  useEffect(() => current.plans.keep(planned, current.plan), [current, planned])
  const setPlan = useCallback<Dispatch<SetStateAction<DeploymentPlan>>>(
    (next) => setBoard((held) => ({ ...held, plan: typeof next === 'function' ? next(held.plan) : next })),
    [],
  )
  return [current.plan, setPlan]
}
