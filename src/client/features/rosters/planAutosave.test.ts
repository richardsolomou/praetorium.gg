import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { DeploymentPlanSave } from '../../../contracts/deploymentPlans'
import { createPlanAutosave } from './planAutosave'

const plan = (x: number): DeploymentPlanSave => ({
  rosterId: 'roster',
  rosterUnits: 'units',
  layoutId: 'layout',
  layoutFingerprint: 'board',
  side: 'attacker',
  placements: { units: [{ pick: 0, entry: 'squad', models: [{ x, y: 0, base: 'r32' }] }] },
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
  return { answers, autosave: createPlanAutosave(send), sent: () => answers.map(({ sent }) => sent) }
}

beforeEach(() => void vi.useFakeTimers())
afterEach(() => void vi.useRealTimers())

it('saves the board once it settles, and not again until it changes', async () => {
  const { autosave, answers, sent } = server()
  const edit = {}
  autosave.save(plan(1), {})
  autosave.save(plan(2), edit)
  expect(autosave.state('layout')).toEqual({ status: 'saving' })
  await vi.advanceTimersByTimeAsync(2_000)
  expect(sent()).toEqual([2])
  await answers[0]!.answer()
  expect(autosave.state('layout')).toEqual({ status: 'saved' })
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
  expect(autosave.state('layout')).toEqual({ status: 'saving' })
  await answers[1]!.answer()
  expect(autosave.state('layout')).toEqual({ status: 'saved' })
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
  await answers[0]!.answer(new Error('This roster changed somewhere else.'))
  expect(autosave.state('layout')).toEqual({ status: 'failed', message: 'This roster changed somewhere else.' })
  autosave.retry()
  autosave.save(plan(2), {})
  await answers[1]!.answer(new Error('Again.'))
  autosave.retry()
  expect(sent()).toEqual([1, 1, 2])
  await answers[2]!.answer()
  expect(autosave.state('layout')).toEqual({ status: 'saved' })
})

it('sends a refused change again as the board is once its roster is read afresh', async () => {
  const { autosave, answers, sent } = server()
  const edit = {}
  autosave.save(plan(1), edit)
  autosave.flush()
  await answers[0]!.answer(new Error('This roster changed somewhere else.'))
  autosave.save(plan(2), edit)
  autosave.flush()
  expect(sent()).toEqual([1, 2])
  expect(autosave.pending()).toBe(true)
  await answers[1]!.answer()
  expect(autosave.pending()).toBe(false)
})

it('sends the board as it became while a refused save was on its way', async () => {
  const { autosave, answers, sent } = server()
  const edit = {}
  autosave.save(plan(1), edit)
  autosave.flush()
  // The roster changed elsewhere and was read afresh, which the board followed.
  autosave.save(plan(2), edit)
  await answers[0]!.answer(new Error('This roster changed somewhere else.'))
  expect(sent()).toEqual([1, 2])
  await answers[1]!.answer(new Error('Again.'))
  expect(autosave.state('layout')).toEqual({ status: 'failed', message: 'Again.' })
  autosave.retry()
  expect(sent()).toEqual([1, 2, 2])
})

it('counts a change it can’t send yet as unsaved', () => {
  const { autosave } = server()
  const edit = {}
  autosave.hold('layout', edit)
  expect([autosave.pending(), autosave.state('layout')]).toEqual([true, { status: 'saving' }])
  autosave.save(plan(1), edit)
  autosave.hold('layout', edit)
  autosave.flush()
  expect(autosave.pending()).toBe(true)
})
