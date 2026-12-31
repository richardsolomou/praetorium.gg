import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { DeploymentPlanSave } from '../../../contracts/deploymentPlans'
import { createPlanAutosave } from './planAutosave'

const plan = (x: number): DeploymentPlanSave => ({
  rosterId: 'roster',
  layoutId: 'layout',
  layoutFingerprint: 'board',
  side: 'attacker',
  placements: { units: [{ pick: 0, models: [{ x, y: 0, base: 'r32' }] }] },
})
/** Saves that answer when the test says. */
function server() {
  const answers: { sent: number; answer: (error?: Error) => Promise<void> }[] = []
  const send = (saved: DeploymentPlanSave) =>
    new Promise<void>((resolve, reject) => {
      answers.push({
        sent: saved.placements.units[0]!.models[0]!.x,
        answer: async (error) => {
          if (error) reject(error)
          else resolve()
          await vi.advanceTimersByTimeAsync(0)
        },
      })
    })
  return { answers, send, autosave: createPlanAutosave(send), sent: () => answers.map(({ sent }) => sent) }
}

beforeEach(() => void vi.useFakeTimers())
afterEach(() => void vi.useRealTimers())

it('saves the board once it settles, and not again until it changes', async () => {
  const { autosave, answers, sent } = server()
  const edit = {}
  autosave.save(plan(1), {})
  autosave.save(plan(2), edit)
  expect(autosave.state('roster', 'layout')).toEqual({ status: 'saving' })
  await vi.advanceTimersByTimeAsync(2_000)
  expect(sent()).toEqual([2])
  await answers[0]!.answer()
  expect(autosave.state('roster', 'layout')).toEqual({ status: 'saved' })
  // The planner reopened, its board followed a roster edited elsewhere, and the player changed nothing.
  autosave.save(plan(3), edit)
  await vi.advanceTimersByTimeAsync(2_000)
  expect(sent()).toEqual([2])
})

it('sends a change made while a save is on its way after it, never beside it', async () => {
  const { autosave, answers, sent } = server()
  autosave.save(plan(1), {})
  await vi.advanceTimersByTimeAsync(2_000)
  autosave.save(plan(2), {})
  await vi.advanceTimersByTimeAsync(2_000)
  expect(sent()).toEqual([1])
  await answers[0]!.answer()
  expect(sent()).toEqual([1, 2])
  expect(autosave.state('roster', 'layout')).toEqual({ status: 'saving' })
  await answers[1]!.answer()
  expect(autosave.state('roster', 'layout')).toEqual({ status: 'saved' })
})

it('sends what still waits when the planner closes', async () => {
  const { autosave, sent } = server()
  autosave.save(plan(1), {})
  autosave.flush()
  expect(sent()).toEqual([1])
})

it('says why a save failed, and keeps the newest board for a retry', async () => {
  const { autosave, answers, sent } = server()
  autosave.save(plan(1), {})
  autosave.flush()
  await answers[0]!.answer(new Error('This layout was updated.'))
  expect(autosave.state('roster', 'layout')).toEqual({ status: 'failed', message: 'This layout was updated.' })
  autosave.retry()
  autosave.save(plan(2), {})
  await answers[1]!.answer(new Error('Again.'))
  autosave.retry()
  expect(sent()).toEqual([1, 1, 2])
  await answers[2]!.answer()
  expect(autosave.state('roster', 'layout')).toEqual({ status: 'saved' })
})

it('counts a change as unsaved until a save of it has answered', async () => {
  const { autosave, answers } = server()
  autosave.save(plan(1), {})
  expect(autosave.pending()).toBe(true)
  autosave.flush()
  await answers[0]!.answer(new Error('Offline.'))
  expect(autosave.pending()).toBe(true)
  autosave.retry()
  await answers[1]!.answer()
  expect(autosave.pending()).toBe(false)
})

it('says so elsewhere when a save fails with no planner showing its layout, and keeps the board for one that does', async () => {
  const { answers, send } = server()
  const unseen = vi.fn()
  const autosave = createPlanAutosave(send, unseen)
  const [closed, edit] = [autosave.subscribe('roster', 'layout', () => {}), {}]
  autosave.save(plan(1), edit)
  autosave.flush()
  await answers[0]!.answer(new Error('Offline.'))
  expect(unseen).not.toHaveBeenCalled()
  // Another layout's planner shows only its own.
  closed()
  autosave.subscribe('roster', 'another-layout', () => {})
  autosave.retry()
  await answers[1]!.answer(new Error('Offline.'))
  expect(unseen).toHaveBeenCalledExactlyOnceWith('Offline.')
  expect(autosave.waiting('roster', 'layout')).toEqual({ plan: plan(1), edit })
  autosave.retry()
  await answers[2]!.answer()
  expect(autosave.waiting('roster', 'layout')).toBeNull()
})
