// @vitest-environment happy-dom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, expect, it } from 'vitest'
import type { PlannedLayout, DeploymentPlan as SavedPlan } from '../../../contracts/deploymentPlans'
import type { RosterPick } from '../../../core/roster'
import type { DeploymentPlan } from '../reference/missions/DeploymentPlanner'
import { pickEditor, usePicks } from './builder/usePicks'
import { type DeploymentPlans, type PlanIdentity, useBoardPlan, useDeploymentPlans } from './useDeploymentPlans'

;(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const LAYOUT: PlannedLayout = { packId: 'pack', you: 'attacker', opponent: 'defender', layoutId: 'layout-a' }
const SQUAD: RosterPick = { entryId: 'intercessors', catalogueId: 'space-marines' }
const at = (pick: number, x: number) => ({ pick, models: [{ x, y: 4, base: 'r32' }] })
/** A plan as saved from the board, which the board then saves over. */
const savedPlan = (units: ReturnType<typeof at>[]): SavedPlan => ({
  id: '00000000-0000-4000-8000-000000000001',
  rosterId: 'roster',
  layoutId: 'layout-a',
  side: 'attacker',
  name: 'Left flank',
  savedAt: 0,
  unitsChanged: false,
  layoutChanged: false,
  layoutFingerprint: null,
  placements: { units },
})

type Editor = {
  edit: ReturnType<typeof pickEditor>
  resetPicks: (picks: readonly RosterPick[]) => void
  ownSave: () => void
  annotated: readonly RosterPick[]
  board: {
    plan: DeploymentPlan
    identity: PlanIdentity
    setPlan: (plan: DeploymentPlan) => void
    setIdentity: (next: (identity: PlanIdentity) => PlanIdentity) => void
  } | null
}

function Board({ plans, seen }: { plans: DeploymentPlans; seen: (board: Editor['board']) => void }) {
  // As the planner opens a board: the one kept for the layout, else an empty one.
  const kept = plans.plan(LAYOUT)
  const empty = { plan: { side: 'attacker', units: [] }, identity: { planId: savedPlan([]).id, name: '', opened: null } }
  const { board, setPlan, setIdentity } = useBoardPlan(plans, LAYOUT, () => kept ?? empty, Boolean(kept))
  seen({ ...board, setPlan, setIdentity })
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
  const { plans, ownSave } = useDeploymentPlans(undefined, false, picks, takenIn)
  const edit = pickEditor(setPicks, { catalogueId: 'space-marines', units: [], limits: new Map([['intercessors', null]]) }, allocateKey)
  seen({ edit, resetPicks, ownSave, annotated })
  return open ? <Board plans={plans} seen={(board) => (editor.board = board)} /> : null
}

const host = document.createElement('div')
const root = createRoot(host)
const editor = {} as Editor
const client = new QueryClient()
afterEach(() => act(() => root.render(null)))

function show(initial: readonly RosterPick[], open: boolean) {
  editor.board = null
  act(() =>
    root.render(
      <QueryClientProvider client={client}>
        <Builder initial={initial} open={open} seen={(seen) => Object.assign(editor, seen)} />
      </QueryClientProvider>,
    ),
  )
}

it('keeps each placement with its unit through a setup save, a roster edit and a reopen', () => {
  const roster = [SQUAD, SQUAD]
  show(roster, true)
  act(() => editor.board!.setPlan({ side: 'attacker', units: [at(0, 10), at(1, 30)] }))
  const saved = savedPlan([at(0, 10), at(1, 30)])
  act(() => editor.board!.setIdentity((identity) => ({ ...identity, planId: saved.id, opened: saved })))

  // Saving the setup takes the list in whole, as it was.
  show(roster, false)
  act(() => {
    editor.ownSave()
    editor.resetPicks(editor.annotated)
  })
  show(roster, true)
  expect(editor.board!.plan.units).toEqual([at(0, 10), at(1, 30)])
  expect(editor.board!.identity.opened?.unitsChanged).toBe(false)

  // Deleting the first squad and duplicating the second leaves the same datasheets in the same order.
  show(roster, false)
  act(() => editor.edit.drop(0))
  act(() => editor.edit.duplicate(0))
  show(roster, true)
  expect(editor.board!.plan.units).toEqual([at(0, 30)])
  // The saved plan was saved on the units before, so Save can't write the changed board over it.
  expect(editor.board!.identity.opened?.unitsChanged).toBe(true)
})

it('starts the open board over when the editor takes in a copy saved elsewhere', () => {
  const roster = [SQUAD, SQUAD]
  show(roster, true)
  act(() => editor.board!.setPlan({ side: 'attacker', units: [at(0, 10), at(1, 30)] }))
  const saved = savedPlan([at(0, 10), at(1, 30)])
  act(() => editor.board!.setIdentity((identity) => ({ ...identity, planId: saved.id, opened: saved })))

  // The other tab deleted the first squad and duplicated the second, which reads just as the list did.
  act(() => editor.resetPicks(roster))
  expect(editor.board!.plan.units).toEqual([])
  expect(editor.board!.identity.opened?.unitsChanged).toBe(true)

  // The board's plan, kept on the units now in the roster, is what the next opening reads.
  show(roster, false)
  show(roster, true)
  expect(editor.board!.plan).toEqual({ side: 'attacker', units: [] })
  // Reopened on a fresh fingerprint, the board still can't save over the plan with nothing of it left.
  expect(editor.board!.identity.opened?.unitsChanged).toBe(true)
})
