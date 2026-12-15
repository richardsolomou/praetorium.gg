// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, expect, it } from 'vitest'
import type { RosterPick } from '../../../core/roster'
import type { DeploymentPlan } from '../reference/missions/DeploymentPlanner'
import { pickEditor, usePicks } from './builder/usePicks'
import { type DeploymentPlans, type PlannedLayout, useBoardPlan, useDeploymentPlans } from './useDeploymentPlans'

;(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const LAYOUT: PlannedLayout = { packId: 'pack', you: 'attacker', opponent: 'defender', layoutId: 'layout-a' }
const SQUAD: RosterPick = { entryId: 'intercessors', catalogueId: 'space-marines' }
const at = (pick: number, x: number) => ({ pick, models: [{ x, y: 4, base: 'r32' }] })

type Editor = {
  edit: ReturnType<typeof pickEditor>
  resetPicks: (picks: readonly RosterPick[]) => void
  ownSave: () => void
  annotated: readonly RosterPick[]
  board: { plan: DeploymentPlan; setPlan: (plan: DeploymentPlan) => void } | null
}

function Board({ plans, seen }: { plans: DeploymentPlans; seen: (board: Editor['board']) => void }) {
  const [plan, setPlan] = useBoardPlan(plans, LAYOUT, 'attacker')
  seen({ plan, setPlan })
  return null
}

function Builder({
  initial,
  open,
  seen,
}: {
  initial: readonly RosterPick[]
  open: boolean
  seen: (editor: Omit<Editor, 'board'>) => void
}) {
  const { setPicks, resetPicks, annotated, allocateKey, picks, takenIn } = usePicks(initial)
  const { plans, ownSave } = useDeploymentPlans(picks, takenIn)
  const edit = pickEditor(setPicks, { catalogueId: 'space-marines', units: [], limits: new Map([['intercessors', null]]) }, allocateKey)
  seen({ edit, resetPicks, ownSave, annotated })
  return open ? <Board plans={plans} seen={(board) => (editor.board = board)} /> : null
}

const host = document.createElement('div')
const root = createRoot(host)
const editor = {} as Editor
afterEach(() => act(() => root.render(null)))

function show(initial: readonly RosterPick[], open: boolean) {
  editor.board = null
  act(() => root.render(<Builder initial={initial} open={open} seen={(seen) => Object.assign(editor, seen)} />))
}

it('keeps each placement with its unit through a setup save, a roster edit and a reopen', () => {
  const roster = [SQUAD, SQUAD]
  show(roster, true)
  act(() => editor.board!.setPlan({ side: 'attacker', units: [at(0, 10), at(1, 30)] }))

  // Saving the setup takes the list in whole, as it was.
  show(roster, false)
  act(() => {
    editor.ownSave()
    editor.resetPicks(editor.annotated)
  })
  show(roster, true)
  expect(editor.board!.plan.units).toEqual([at(0, 10), at(1, 30)])

  // Deleting the first squad and duplicating the second leaves the same datasheets in the same order.
  show(roster, false)
  act(() => editor.edit.drop(0))
  act(() => editor.edit.duplicate(0))
  show(roster, true)
  expect(editor.board!.plan.units).toEqual([at(0, 30)])
})

it('starts the open board over when the editor takes in a copy saved elsewhere', () => {
  const roster = [SQUAD, SQUAD]
  show(roster, true)
  act(() => editor.board!.setPlan({ side: 'attacker', units: [at(0, 10), at(1, 30)] }))

  // The other tab deleted the first squad and duplicated the second, which reads just as the list did.
  act(() => editor.resetPicks(roster))
  expect(editor.board!.plan.units).toEqual([])

  // The board's plan, kept on the units now in the roster, is what the next opening reads.
  show(roster, false)
  show(roster, true)
  expect(editor.board!.plan).toEqual({ side: 'attacker', units: [] })
})
