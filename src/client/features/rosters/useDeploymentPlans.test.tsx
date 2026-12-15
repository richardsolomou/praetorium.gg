// @vitest-environment happy-dom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, expect, it, vi } from 'vitest'
import type { PlannedLayout, DeploymentPlan as SavedPlan } from '../../../contracts/deploymentPlans'
import type { TerrainLayout, TerrainTemplate } from '../../../contracts/terrain'
import type { RosterPick } from '../../../core/roster'
import { plannedPlacements } from '../reference/missions/deploymentPlans'
import { pickEditor, usePicks } from './builder/usePicks'
import { type DeploymentPlans, useBoardPlan, useDeploymentPlans, useDrawnBattlefield } from './useDeploymentPlans'

// Each fingerprint answers when the test says, as a slow device works one out after the geometry it's for is on screen.
const { digests } = vi.hoisted(() => ({ digests: new Map<unknown, (digest: string) => void>() }))
vi.mock('../../../shared/battlefieldDigest', () => ({
  battlefieldDigest: (layout: unknown) => new Promise<string>((resolve) => digests.set(layout, resolve)),
}))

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
  board: ReturnType<typeof useBoardPlan> | null
}

function Board({ plans, drawn, seen }: { plans: DeploymentPlans; drawn: string | undefined; seen: (board: Editor['board']) => void }) {
  // As the planner opens a board: the one kept for the layout, else an empty one.
  const kept = plans.plan(LAYOUT)
  const empty = {
    plan: { side: 'attacker', units: [] },
    battlefield: null,
    identity: { planId: savedPlan([]).id, name: '', opened: null },
  }
  seen(useBoardPlan(plans, LAYOUT, () => kept ?? empty, Boolean(kept), drawn))
  return null
}

function Builder({
  initial,
  open,
  drawn,
  seen,
}: {
  initial: readonly RosterPick[]
  open: boolean
  /** The battlefield the planner draws, undefined while it's worked out. */
  drawn: string | undefined
  seen: (editor: Omit<Editor, 'board'>) => void
}) {
  const { setPicks, resetPicks, annotated, allocateKey, picks, takenIn } = usePicks(initial)
  const { plans, ownSave } = useDeploymentPlans(undefined, false, picks, takenIn)
  const edit = pickEditor(setPicks, { catalogueId: 'space-marines', units: [], limits: new Map([['intercessors', null]]) }, allocateKey)
  seen({ edit, resetPicks, ownSave, annotated })
  return open ? <Board plans={plans} drawn={drawn} seen={(board) => (editor.board = board)} /> : null
}

const host = document.createElement('div')
const root = createRoot(host)
const editor = {} as Editor
const client = new QueryClient()
afterEach(() => act(() => root.render(null)))

/** `drawn` null: the planner is still working out the battlefield it draws. */
function show(initial: readonly RosterPick[], open: boolean, drawn: string | null = 'battlefield') {
  editor.board = null
  act(() =>
    root.render(
      <QueryClientProvider client={client}>
        <Builder initial={initial} open={open} drawn={drawn ?? undefined} seen={(seen) => Object.assign(editor, seen)} />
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

it('keeps a board’s placements off a battlefield they weren’t placed on', () => {
  show([SQUAD, SQUAD], true, 'before')
  act(() => editor.board!.setPlan({ side: 'attacker', units: [at(0, 10)] }))

  // The layout is revised while the editor keeps the board: it reopens on the new battlefield with nothing placed.
  show([SQUAD, SQUAD], false, 'after')
  show([SQUAD, SQUAD], true, 'after')
  expect(editor.board!.plan.units).toEqual([])
  expect(editor.board!.hidden).toBe(true)

  // A unit placed now stands on the new battlefield, and the old placements go.
  act(() => editor.board!.setPlan((current) => ({ ...current, units: [...current.units, at(1, 30)] })))
  expect(editor.board!.plan.units).toEqual([at(1, 30)])
  expect(editor.board!.hidden).toBe(false)

  // Refreshed geometry is on screen before its fingerprint: a unit dropped then would carry the old one, so it isn't placed.
  show([SQUAD, SQUAD], true, null)
  act(() => editor.board!.setPlan((current) => ({ ...current, units: [...current.units, at(0, 50)] })))
  show([SQUAD, SQUAD], true, 'after')
  expect(editor.board!.plan.units).toEqual([at(1, 30)])
})

it('draws no battlefield while the fingerprint of the geometry on screen is worked out', async () => {
  const seen: (string | undefined)[] = []
  const templates: TerrainTemplate[] = []
  function Drawn({ layout }: { layout: TerrainLayout }) {
    seen.push(useDrawnBattlefield(layout, undefined, templates).drawn)
    return null
  }
  const before = { id: 'before' } as TerrainLayout
  const after = { id: 'after' } as TerrainLayout
  await act(async () => root.render(<Drawn layout={before} />))
  await act(async () => digests.get(before)!('before'))
  expect(seen.at(-1)).toBe('before')

  seen.length = 0
  await act(async () => root.render(<Drawn layout={after} />))
  // Every render of the new geometry before its fingerprint is in draws none, never the one before.
  expect(seen.length).toBeGreaterThan(0)
  expect(seen.every((each) => each === undefined)).toBe(true)
  await act(async () => digests.get(after)!('after'))
  expect(seen.at(-1)).toBe('after')
})

it('puts a plan’s models back once the board draws the battlefield they were placed on', () => {
  // The device draws an older download until the current reference lands.
  show([SQUAD], true, 'download')
  const saved = { ...savedPlan([at(0, 10)]), layoutFingerprint: 'current' }
  const { units, battlefield } = plannedPlacements(saved, 'download')
  act(() => editor.board!.openPlan({ side: saved.side, units }, battlefield))
  expect(editor.board!.plan.units).toEqual([])

  show([SQUAD], true, 'current')
  expect(editor.board!.plan.units).toEqual([at(0, 10)])
})
