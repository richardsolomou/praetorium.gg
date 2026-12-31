import type { QueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import type { DeploymentPlanSave } from '../../../contracts/deploymentPlans'
import { saveDeploymentPlan } from '../../functions'
import { meKey } from '../../queries'
import { errorMessage } from '../../queryClient'

/** `failed` keeps what it couldn't save, for a retry or the next change to send. */
export type PlanSaveState = { status: 'saving' } | { status: 'saved' } | { status: 'failed'; message: string }

const SAVING: PlanSaveState = { status: 'saving' }
const SAVED: PlanSaveState = { status: 'saved' }
/** Long enough for one placement to follow another, and short enough that closing the page soon after loses nothing. */
const SETTLE_MS = 800

type Layout = {
  key: string
  edit: object | null
  /** The board as last given, which is newer than the stored plan while a save of it waits. */
  latest: DeploymentPlanSave | null
  due: DeploymentPlanSave | null
  timer: ReturnType<typeof setTimeout> | undefined
  sending: boolean
  state: PlanSaveState
}

const keyOf = (rosterId: string, layoutId: string) => `${rosterId}/${layoutId}`

/**
 * Saves each layout's board shortly after it changes. A layout's saves go one at a time, so an earlier one never lands on a later, and
 * outlive the planner, so closing it loses nothing. `unseen` is told why a save failed while no planner shows its layout, and nothing
 * is sent but held while `active` says no.
 */
export function createPlanAutosave(
  send: (plan: DeploymentPlanSave) => Promise<unknown>,
  unseen: (message: string) => void = () => {},
  active: () => boolean = () => true,
) {
  const layouts = new Map<string, Layout>()
  /** By layout: the planners that show it. */
  const listeners = new Map<string, Set<() => void>>()
  const become = (layout: Layout, state: PlanSaveState) => {
    layout.state = state
    for (const listener of listeners.get(layout.key) ?? []) listener()
  }
  const run = async (layout: Layout) => {
    clearTimeout(layout.timer)
    layout.timer = undefined
    if (layout.sending || !layout.due || !active()) return
    const plan = layout.due
    layout.due = null
    layout.sending = true
    become(layout, SAVING)
    try {
      await send(plan)
      layout.sending = false
      if (!layout.due) become(layout, SAVED)
      else if (layout.timer === undefined) void run(layout)
    } catch (error) {
      layout.sending = false
      layout.due ??= plan
      const message = errorMessage(error)
      become(layout, { status: 'failed', message })
      if (!listeners.get(layout.key)?.size) unseen(message)
    }
  }
  return {
    /** `edit` is the player's change the plan was made for: once that is saved, only another one is. */
    save: (plan: DeploymentPlanSave, edit: object) => {
      const key = keyOf(plan.rosterId, plan.layoutId)
      const layout = layouts.get(key) ?? { key, edit: null, latest: null, due: null, timer: undefined, sending: false, state: SAVED }
      if (layout.edit === edit) return
      layouts.set(key, layout)
      layout.edit = edit
      layout.latest = plan
      layout.due = plan
      clearTimeout(layout.timer)
      layout.timer = setTimeout(() => void run(layout), SETTLE_MS)
      become(layout, SAVING)
    },
    /** Sends what still waits, as the planner closes or the page goes away. */
    flush: () => {
      for (const layout of layouts.values()) if (layout.timer !== undefined) void run(layout)
    },
    retry: () => {
      for (const layout of layouts.values()) void run(layout)
    },
    pending: () => [...layouts.values()].some((layout) => layout.sending || layout.due !== null),
    state: (rosterId: string, layoutId: string) => layouts.get(keyOf(rosterId, layoutId))?.state,
    /** The board still to be saved, which a planner opened again shows rather than the stored plan. */
    waiting: (rosterId: string, layoutId: string) => {
      const layout = layouts.get(keyOf(rosterId, layoutId))
      return layout?.edit && layout.latest && (layout.sending || layout.due) ? { plan: layout.latest, edit: layout.edit } : null
    },
    subscribe: (rosterId: string, layoutId: string, listener: () => void) => {
      const key = keyOf(rosterId, layoutId)
      const showing = listeners.get(key) ?? new Set()
      listeners.set(key, showing.add(listener))
      return () => void showing.delete(listener)
    },
  }
}
export type PlanAutosave = ReturnType<typeof createPlanAutosave>

const playerOf = (queryClient: QueryClient) => queryClient.getQueryData<{ id: string } | null>(meKey())?.id
const autosaves = new WeakMap<QueryClient, Map<string | undefined, PlanAutosave>>()

/**
 * The signed-in player's saves, which wait here while they move about the app, so one that fails after they leave the roster is still
 * tried again. Signing out keeps the page, so theirs wait for them to come back, and never go out under another player's session.
 */
export function planAutosaveOf(queryClient: QueryClient): PlanAutosave {
  const player = playerOf(queryClient)
  const held = autosaves.get(queryClient) ?? new Map<string | undefined, PlanAutosave>()
  autosaves.set(queryClient, held)
  const found = held.get(player)
  if (found) return found
  const mine = () => playerOf(queryClient) === player
  const autosave = createPlanAutosave(
    async (plan) => {
      await saveDeploymentPlan({ data: plan })
      // The open board is newer than any read of it, so what is on screen reads nothing back.
      void queryClient.invalidateQueries({ queryKey: ['deployment-plans'], refetchType: 'none' })
    },
    (message) => toast.error(`Your last deployment change isn’t saved yet. ${message}`, { id: 'deployment-plan-unsaved' }),
    mine,
  )
  held.set(player, autosave)
  if (typeof window === 'undefined') return autosave
  document.addEventListener('visibilitychange', () => document.visibilityState === 'hidden' && autosave.flush())
  window.addEventListener('online', autosave.retry)
  // A page that goes with a change unsaved loses it, so the browser asks first, also after a sign-out, as signing in loads a new page.
  window.addEventListener('beforeunload', (event) => {
    if (!autosave.pending()) return
    autosave.flush()
    event.preventDefault()
    // oxlint-disable-next-line typescript/no-deprecated -- Chrome before 119, inside the build target, asks only when this is set.
    event.returnValue = true
  })
  return autosave
}
