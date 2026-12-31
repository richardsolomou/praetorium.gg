import type { DeploymentPlanSave } from '../../../contracts/deploymentPlans'
import { errorMessage } from '../../queryClient'

/** `failed` keeps what it couldn't save, for a retry or the next change to send. */
export type PlanSaveState = { status: 'saving' } | { status: 'saved' } | { status: 'failed'; message: string }

const SAVING: PlanSaveState = { status: 'saving' }
const SAVED: PlanSaveState = { status: 'saved' }
/** Long enough for one placement to follow another, and short enough that closing the page soon after loses nothing. */
const SETTLE_MS = 800

type Layout = {
  edit: object | null
  /** The change can't be sent yet, as the roster it was made on is unread. */
  held: boolean
  /** The board as last given, which can follow a roster read afresh while an older one is on its way. */
  latest: DeploymentPlanSave | null
  due: DeploymentPlanSave | null
  timer: ReturnType<typeof setTimeout> | undefined
  sending: boolean
  state: PlanSaveState
}

/**
 * Saves each layout's board shortly after it changes. A layout's saves go one at a time, so an earlier one never lands on a later, and
 * outlive the planner, so closing it loses nothing.
 */
export function createPlanAutosave(send: (plan: DeploymentPlanSave) => Promise<unknown>) {
  const layouts = new Map<string, Layout>()
  const listeners = new Set<() => void>()
  const become = (layout: Layout, state: PlanSaveState) => {
    layout.state = state
    for (const listener of listeners) listener()
  }
  const run = async (layout: Layout) => {
    clearTimeout(layout.timer)
    layout.timer = undefined
    if (layout.sending || !layout.due) return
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
      const refreshed = !layout.due && layout.latest !== plan
      layout.due ??= layout.latest
      become(layout, { status: 'failed', message: errorMessage(error) })
      if (refreshed) void run(layout)
    }
  }
  const layoutOf = (layoutId: string) => {
    const layout = layouts.get(layoutId) ?? {
      edit: null,
      held: false,
      latest: null,
      due: null,
      timer: undefined,
      sending: false,
      state: SAVED,
    }
    layouts.set(layoutId, layout)
    return layout
  }
  return {
    /** Counts the player's change as unsaved until `save` can be given it. */
    hold: (layoutId: string, edit: object) => {
      const layout = layoutOf(layoutId)
      if (layout.edit === edit || layout.held) return
      layout.held = true
      if (layout.state === SAVED) become(layout, SAVING)
    },
    /** `edit` is the player's change the plan was made for: once that is saved, only another one is. */
    save: (plan: DeploymentPlanSave, edit: object) => {
      const layout = layoutOf(plan.layoutId)
      layout.held = false
      layout.latest = plan
      // One that still waits is sent as the board is now, whose roster can have changed since.
      if (layout.edit === edit && !layout.due) return
      layout.edit = edit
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
    pending: () => [...layouts.values()].some((layout) => layout.held || layout.sending || layout.due !== null),
    state: (layoutId: string) => layouts.get(layoutId)?.state,
    subscribe: (listener: () => void) => {
      listeners.add(listener)
      return () => void listeners.delete(listener)
    },
  }
}
export type PlanAutosave = ReturnType<typeof createPlanAutosave>
