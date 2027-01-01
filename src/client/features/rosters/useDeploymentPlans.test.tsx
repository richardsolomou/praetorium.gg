// @vitest-environment happy-dom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, expect, it, vi } from 'vitest'
import { type PlannedLayout, plannedLayoutKey, type DeploymentPlan as SavedPlan } from '../../../contracts/deploymentPlans'
import type { TerrainLayout, TerrainTemplate } from '../../../contracts/terrain'
import type { RosterPick } from '../../../core/roster'
import { meKey } from '../../queries'
import { plannedPlacements, unitIdentities } from '../reference/missions/deploymentPlans'
import { pickEditor, usePicks } from './builder/usePicks'
import { type DeploymentPlans, type KeptBoard, useBoardPlan, useDeploymentPlans, useDrawnBattlefield } from './useDeploymentPlans'

// Each fingerprint answers when the test says, as a slow device works one out after the geometry it's for is on screen.
const { digests, saves } = vi.hoisted(() => ({
  digests: new Map<unknown, (digest: string) => void>(),
  saves: vi.fn((): Promise<unknown> => new Promise(() => {})),
}))
vi.mock('../../../shared/battlefieldDigest', () => ({
  battlefieldDigest: (layout: unknown) => new Promise<string>((resolve) => digests.set(layout, resolve)),
}))

vi.mock('../../functions', async (original) => ({
  ...(await original<typeof import('../../functions')>()),
  saveDeploymentPlan: saves,
}))

;(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const LAYOUT: PlannedLayout = { packId: 'pack', you: 'attacker', opponent: 'defender', layoutId: 'layout-a' }
const SQUAD: RosterPick = { entryId: 'intercessors', catalogueId: 'space-marines' }
const CAPTAIN: RosterPick = { entryId: 'captain', catalogueId: 'space-marines' }
const at = (pick: number, x: number) => ({ pick, models: [{ x, y: 4, base: 'r32' }] })
const savedPlan = (units: ReturnType<typeof at>[]): SavedPlan => ({
  side: 'attacker',
  unitsChanged: false,
  layoutChanged: false,
  layoutFingerprint: null,
  placements: { units },
})

type Editor = {
  edit: ReturnType<typeof pickEditor>
  setPicks: ReturnType<typeof usePicks>['setPicks']
  resetPicks: (picks: readonly RosterPick[]) => void
  ownSave: () => void
  annotated: readonly RosterPick[]
  plans: DeploymentPlans
  board: ReturnType<typeof useBoardPlan> | null
}

const EMPTY: KeptBoard = { plan: { side: 'attacker', units: [] }, battlefield: null, apart: false }
let opened = EMPTY

function Board({ plans, drawn, seen }: { plans: DeploymentPlans; drawn: string | undefined; seen: (board: Editor['board']) => void }) {
  // As the planner opens a board: the one kept for the layout, else the saved plan's.
  const kept = plans.plan(LAYOUT)
  seen(useBoardPlan(plans, LAYOUT, () => kept ?? opened, Boolean(kept), drawn))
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
  const { plans, ownSave } = useDeploymentPlans(rosterId, false, picks, takenIn)
  const edit = pickEditor(setPicks, { catalogueId: 'space-marines', units: [], limits: new Map([['intercessors', null]]) }, allocateKey)
  seen({ edit, setPicks, resetPicks, ownSave, annotated, plans })
  return open ? <Board plans={plans} drawn={drawn} seen={(board) => (editor.board = board)} /> : null
}

const host = document.createElement('div')
const root = createRoot(host)
const editor = {} as Editor
const client = new QueryClient()
let rosterId: string | undefined
afterEach(() => {
  opened = EMPTY
  rosterId = undefined
  act(() => root.render(null))
})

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
  expect(editor.board!.plan.units).toMatchObject([at(0, 30)])
})

it('keeps each placement with its unit when the editor takes in a copy saved elsewhere', () => {
  show([SQUAD, CAPTAIN, SQUAD], true)
  act(() => editor.board!.setPlan({ side: 'attacker', units: [at(0, 10), at(1, 20), at(2, 30)] }))
  act(() => editor.resetPicks([CAPTAIN, SQUAD]))
  // The captain still leads a squad, so the squad before it is the one that went.
  expect(editor.board!.plan.units).toEqual([at(0, 20), at(1, 30)])
})

it('keeps the larger squad where it stands when a copy saved elsewhere has lost the smaller', () => {
  const [five, ten] = [
    { ...SQUAD, models: 5 },
    { ...SQUAD, models: 10 },
  ]
  show([five, ten], true)
  act(() => editor.board!.setPlan({ side: 'attacker', units: [at(0, 10), at(1, 30)] }))
  act(() => editor.resetPicks([ten]))
  expect(editor.board!.plan.units).toMatchObject([at(0, 30)])
})

it('tells squads resized since they were placed apart in a copy saved elsewhere', () => {
  const sized = (models: number) => ({ ...SQUAD, models })
  show([sized(5), sized(10)], true)
  act(() => editor.board!.setPlan({ side: 'attacker', units: [at(0, 10), at(1, 30)] }))
  show([sized(5), sized(10)], false)
  act(() => editor.setPicks((picks) => picks.map((pick, index) => ({ ...pick, models: index ? 5 : 10 }))))
  act(() => editor.resetPicks([CAPTAIN, sized(10), sized(5)]))
  show([sized(5), sized(10)], true)
  expect(editor.board!.plan.units).toEqual([at(1, 10), at(2, 30)])
})

it('never gives a deleted unit’s place to one added after it, and takes neither for a change to the board', () => {
  show([SQUAD], true)
  act(() => editor.board!.setPlan({ side: 'attacker', units: [at(0, 10)] }))
  const { edit } = editor.board!
  show([SQUAD], false)
  act(() => editor.edit.duplicate(0))
  act(() => editor.edit.drop(0))
  show([SQUAD], true)
  expect(editor.board!.plan.units).toEqual([])
  expect(editor.board!.edit).toBe(edit)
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

it('keeps and saves a board only for what the player changed', () => {
  show([SQUAD, SQUAD], true)
  act(() => editor.board!.setPlan((current) => ({ ...current, units: [] }), true))
  expect([editor.board!.worked, editor.board!.edit]).toEqual([false, undefined])
  act(() => editor.board!.setPlan((current) => ({ ...current, units: [at(0, 10)] })))
  act(() => editor.board!.setPlan((current) => ({ ...current, units: [] }), true))
  expect(editor.board!.worked).toBe(true)
})

it('puts a plan’s models back once the board draws the battlefield they were placed on', () => {
  // The device draws an older download until the current reference lands.
  const { units, battlefield } = plannedPlacements({ ...savedPlan([at(0, 10)]), layoutFingerprint: 'current' }, 'download')
  opened = { plan: { side: 'attacker', units }, battlefield, apart: false }
  show([SQUAD], true, 'download')
  expect(editor.board!.plan.units).toEqual([])
  expect(editor.board!.hidden).toBe(true)

  show([SQUAD], true, 'current')
  expect(editor.board!.plan.units).toEqual([at(0, 10)])
})

it('holds circles alone back from another battlefield, and while the one drawn is worked out, then puts them back', () => {
  const circles = [{ x: 20, y: 30, range: 6 as const }]
  opened = { plan: { side: 'attacker', units: [], circles }, battlefield: 'current', apart: false }
  show([SQUAD], true, 'download')
  expect([editor.board!.plan.circles, editor.board!.hidden]).toEqual([undefined, true])
  show([SQUAD], true, null)
  expect([editor.board!.plan.circles, editor.board!.hidden]).toEqual([undefined, false])
  show([SQUAD], true, 'current')
  expect([editor.board!.plan.circles, editor.board!.hidden]).toEqual([circles, false])
  // The player changed nothing, so nothing of it is saved.
  expect(editor.board!.edit).toBeUndefined()
})

it('asks before the page goes with a change unsaved, and not otherwise', async () => {
  saves.mockResolvedValueOnce(null)
  show([SQUAD], true)
  /** What the browser reads to decide: Chrome before 119 asks for `returnValue` alone. */
  const leave = () => {
    const event = new Event('beforeunload', { cancelable: true })
    window.dispatchEvent(event)
    return { prevented: event.defaultPrevented, returnValue: Reflect.get(event, 'returnValue') }
  }
  expect(leave()).toEqual({ prevented: false })
  const plan = {
    rosterId: 'roster',
    layoutId: 'layout-a',
    layoutFingerprint: 'board',
    side: 'attacker',
    placements: { units: [at(0, 10)] },
  }
  editor.plans.autosave.save(plan, {})
  expect(leave()).toEqual({ prevented: true, returnValue: true })
  // Leaving sent it, so there is nothing left to ask about.
  await act(async () => {})
  expect(leave()).toEqual({ prevented: false })
})

it('shows a change still to be saved when the player comes back to the roster, and never sends it for another player', async () => {
  client.setQueryData(meKey(), { id: 'player' })
  rosterId = 'roster'
  saves.mockRejectedValue(new Error('Offline.'))
  show([SQUAD, CAPTAIN], true)
  const placements = { units: [at(0, 10), at(1, 11)], lineup: unitIdentities([SQUAD, CAPTAIN]) }
  editor.plans.autosave.save(
    { rosterId, layoutId: plannedLayoutKey(LAYOUT), layoutFingerprint: 'battlefield', side: 'defender', placements },
    {},
  )
  await act(async () => root.render(null))
  expect(saves).toHaveBeenCalledTimes(1)

  // Back on the roster, whose first unit has gone since.
  show([CAPTAIN], true)
  expect(editor.board!.plan).toMatchObject({ side: 'defender', units: [at(0, 11)] })

  client.setQueryData(meKey(), { id: 'another' })
  const before = saves.mock.calls.length
  await act(async () => void window.dispatchEvent(new Event('online')))
  expect(saves).toHaveBeenCalledTimes(before)
  expect(editor.plans.autosave.pending()).toBe(true)
  // Signing in loads a new page, which would drop it, so the browser asks.
  const signingIn = new Event('beforeunload', { cancelable: true })
  window.dispatchEvent(signingIn)
  expect(signingIn.defaultPrevented).toBe(true)
  expect(saves).toHaveBeenCalledTimes(before)

  // Signed back in, it goes out.
  client.setQueryData(meKey(), { id: 'player' })
  saves.mockResolvedValue(null)
  await act(async () => void window.dispatchEvent(new Event('online')))
  expect(saves).toHaveBeenCalledTimes(before + 1)
  expect(editor.plans.autosave.pending()).toBe(false)
})
