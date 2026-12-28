// @vitest-environment happy-dom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, createElement, useEffect, useMemo, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { beforeEach, expect, it, vi } from 'vitest'
import type { RosterPick } from '../../../core/roster'
import { rosterSetupOf } from './rosterDraft'
import { annotatedPicks } from './rosterPicks'
import { useRosterAutosave } from './useRosterAutosave'

const mocks = vi.hoisted(() => ({ save: vi.fn(), engine: null as object | null }))
vi.mock('../../functions', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../functions')>()),
  saveRoster: mocks.save,
}))
// A device's store of saved work, absent unless a test gives this device one.
vi.mock('../../offline/localRuntime', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../offline/localRuntime')>()),
  localEngine: () => mocks.engine,
}))
vi.mock('../../queries', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../queries')>()),
  invalidateSavedRosters: vi.fn(),
}))

const prep = { stratagems: [], secondaries: [] }
const champion = { points: 20, abilities: [{ name: 'Crucible Champion', description: 'Fights first.' }] }
// A copy as the page opens it: an older one is a copy an older app left on this device, without the customisations the
// server kept; a refetch brings the server's copy with them.
const copy = (updatedAt: number, older: boolean, picks: RosterPick[]) => ({
  id: 'list',
  name: 'Shield Host',
  catalogueId: 'custodes',
  detachmentIds: ['shield-host'],
  disposition: null,
  limit: 2000,
  picks,
  waivedRules: [],
  visibility: 'private' as const,
  source: 'editable' as const,
  updatedAt,
  older,
})
const stripped = copy(100, true, [{ entryId: 'captain' }, { entryId: 'guard' }])
const fetched = (updatedAt: number) => copy(updatedAt, false, [{ entryId: 'captain', custom: champion }, { entryId: 'guard' }])

let edit: (picks: RosterPick[]) => void = () => {}
let showPlan: (shown: boolean) => void = () => {}
let reloads = 0
let adoptRestored: (updatedAt: number) => void = () => {}
let nextSession: () => { id: string } = () => ({ id: '' })
let saving = false
// The builder's own wiring: the picks it edits, and a reload that takes the opened copy in whole.
function Builder({
  initial,
  guest,
  revision,
}: {
  initial: ReturnType<typeof copy>
  guest?: { onDraftChange: (draft: unknown) => boolean }
  revision?: string | null
}) {
  const [picks, setPicks] = useState(initial.picks)
  // Held in state as ListBuilder holds it: a setup new each render would rerun the autosave in the render that adopts a copy.
  const opened = () => {
    const { name: openedName, ...rest } = rosterSetupOf(initial)
    return [openedName, rest] as const
  }
  const [[name, setup], setSetup] = useState(opened)
  const annotated = useMemo(() => annotatedPicks(picks), [picks])
  useEffect(() => {
    edit = setPicks
    showPlan = (startingPlanShown) => setSetup(([current, rest]) => [current, { ...rest, startingPlanShown }])
  }, [])
  const autosave = useRosterAutosave({
    initial,
    olderCopy: initial.older,
    prep,
    name,
    setup,
    savedPrep: prep,
    annotated,
    editable: true,
    guest,
    remindersPending: false,
    reload: () => {
      reloads += 1
      setPicks(initial.picks)
      setSetup(opened)
    },
    revision,
  })
  useEffect(() => {
    adoptRestored = autosave.adoptRestored
    nextSession = autosave.nextSession
  }, [autosave.adoptRestored, autosave.nextSession])
  useEffect(() => {
    saving = autosave.saving
  })
  return null
}

const client = new QueryClient()
let root: ReturnType<typeof createRoot>
const show = (initial: ReturnType<typeof copy>, guest?: { onDraftChange: (draft: unknown) => boolean }, revision?: string | null) =>
  act(async () => root.render(createElement(QueryClientProvider, { client }, createElement(Builder, { initial, guest, revision }))))
// Past the autosave's settle pause, with the save it starts answered.
const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 300)))
const sent = () => mocks.save.mock.calls.map(([save]) => ({ fromOlderCopy: Boolean(save.fromOlderCopy), picks: save.data.picks.length }))

beforeEach(() => {
  mocks.save.mockReset()
  mocks.engine = null
  reloads = 0
  root = createRoot(document.createElement('div'))
})

it("says every save from a builder opened on an older app's copy never read the customisations, when a device clock ahead skips the refetch", async () => {
  // The device's clock runs ahead of the server's, so its own save dates the list past the server's later copy.
  mocks.save.mockResolvedValue({ id: 'list', updatedAt: 10_000 })
  await show(stripped)
  await act(async () => edit([...stripped.picks, { entryId: 'wardens' }]))
  await settle()
  await show(fetched(500))
  await act(async () => edit([...stripped.picks, { entryId: 'wardens' }, { entryId: 'wardens' }]))
  await settle()
  expect({ reloads, sent: sent() }).toEqual({
    reloads: 0,
    sent: [
      { fromOlderCopy: true, picks: 3 },
      { fromOlderCopy: true, picks: 4 },
    ],
  })
})

it("says so when the refetch lands while an edit of the older app's copy is unsettled", async () => {
  mocks.save.mockResolvedValue({ id: 'list', updatedAt: 200 })
  await show(stripped)
  await act(async () => edit([...stripped.picks, { entryId: 'wardens' }]))
  await show(fetched(150))
  await settle()
  expect({ reloads, sent: sent() }).toEqual({ reloads: 0, sent: [{ fromOlderCopy: true, picks: 3 }] })
})

it("says a save read the customisations once the builder takes in the server's copy", async () => {
  mocks.save.mockResolvedValue({ id: 'list', updatedAt: 300 })
  await show(stripped)
  await show(fetched(150))
  await settle()
  await act(async () => edit([...fetched(150).picks, { entryId: 'wardens' }]))
  await settle()
  expect({ reloads, sent: sent() }).toEqual({ reloads: 1, sent: [{ fromOlderCopy: false, picks: 3 }] })
})

it("says a save read the customisations once a refetch shows the server's copy is the one the page holds", async () => {
  mocks.save.mockResolvedValue({ id: 'list', updatedAt: 300 })
  await show(stripped)
  await show({ ...stripped, updatedAt: 150, older: false })
  await act(async () => edit([...stripped.picks, { entryId: 'wardens' }]))
  await settle()
  expect({ reloads, sent: sent() }).toEqual({ reloads: 0, sent: [{ fromOlderCopy: false, picks: 3 }] })
})

it('takes in a newer copy without sending the older draft over it when an undone edit settles in the same render', async () => {
  mocks.save.mockResolvedValue({ id: 'list', updatedAt: 300 })
  const opened = copy(100, false, [{ entryId: 'captain' }, { entryId: 'guard' }])
  const newer = copy(200, false, [{ entryId: 'captain' }, { entryId: 'guard' }, { entryId: 'wardens' }])
  await show(opened)
  await act(async () => edit([...opened.picks, { entryId: 'wardens' }]))
  await act(async () => edit([...opened.picks]))
  // The undo's settle pause ends while another tab's save is fetched, and both land in one render.
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 200))
    root.render(createElement(QueryClientProvider, { client }, createElement(Builder, { initial: newer })))
  })
  await settle()
  await act(async () => edit([...newer.picks, { entryId: 'wardens' }]))
  await settle()
  expect({ reloads, sent: sent() }).toEqual({ reloads: 1, sent: [{ fromOlderCopy: false, picks: 4 }] })
})

it('saves an edit gone back to after a waiting save took a newer one with it', async () => {
  let answer!: (row: { id: string; updatedAt: number }) => void
  mocks.save.mockResolvedValue({ id: 'list', updatedAt: 300 })
  mocks.save.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)))
  const opened = copy(100, false, [{ entryId: 'captain' }, { entryId: 'guard' }])
  const withWardens = (count: number) => [...opened.picks, ...Array.from({ length: count }, () => ({ entryId: 'wardens' }))]
  await show(opened)
  await act(async () => edit(withWardens(1)))
  await settle()
  // This edit's save waits on the first one's answer, and by then the page holds a third Wardens.
  await act(async () => edit(withWardens(2)))
  await settle()
  await act(async () => edit(withWardens(3)))
  await act(async () => answer({ id: 'list', updatedAt: 200 }))
  await act(async () => edit(withWardens(2)))
  await settle()
  expect(sent().map(({ picks }) => picks)).toEqual([3, 5, 4])
})

it('keeps an edit on the device the moment it is made, so leaving the page straight after keeps it', async () => {
  mocks.engine = {}
  mocks.save.mockResolvedValue({ id: 'list', updatedAt: 300 })
  const opened = copy(100, false, [{ entryId: 'captain' }, { entryId: 'guard' }])
  await show(opened)
  await act(async () => edit([...opened.picks, { entryId: 'wardens' }]))
  const kept = mocks.save.mock.calls.map(([save]) => ({ picks: save.data.picks.length, settling: save.settling }))
  await settle()
  expect({ kept, sent: mocks.save.mock.calls.length }).toEqual({ kept: [{ picks: 3, settling: true }], sent: 1 })
})

it("keeps a visitor's edit the moment it is made", async () => {
  const kept: number[] = []
  const opened = copy(100, false, [{ entryId: 'captain' }, { entryId: 'guard' }])
  await show({ ...opened, id: '' }, { onDraftChange: (draft) => (kept.push((draft as { picks: unknown[] }).picks.length), false) })
  await act(async () => edit([...opened.picks, { entryId: 'wardens' }]))
  expect(kept).toEqual([2, 3])
})

it('says who sees the plan only in the save after it was changed here, and again where that save failed', async () => {
  const shown = (updatedAt: number, startingPlanShown: boolean) => ({ ...fetched(updatedAt), startingPlanShown })
  const said = () => mocks.save.mock.calls.map(([save]) => save.data.startingPlanShown)
  const add = async (count: number) => {
    await act(async () => edit([...stripped.picks, ...Array.from({ length: count }, () => ({ entryId: 'wardens' }))]))
    await settle()
  }
  mocks.save.mockResolvedValue({ id: 'list', updatedAt: 200 })
  await show(shown(100, true))
  // Turned off on another page meanwhile, which this one has not read.
  await add(1)
  expect(said()).toEqual([undefined])

  mocks.save.mockRejectedValueOnce(new Error('Offline'))
  await act(async () => showPlan(false))
  await settle()
  await add(2)
  await add(3)
  expect(said()).toEqual([undefined, false, false, undefined])

  // Once the page takes in a copy that shows it, that is what it read.
  mocks.save.mockResolvedValue({ id: 'list', updatedAt: 400 })
  await show(shown(300, true))
  await add(4)
  expect(said().at(-1)).toBeUndefined()
})

it('names the version the page read with every save a device queues, as the service answers none to move it on', async () => {
  mocks.engine = {}
  mocks.save.mockResolvedValue({ id: 'list', updatedAt: 200, revision: null })
  const opened = fetched(150)
  await show(opened, undefined, 'list:2')
  await act(async () => edit([...opened.picks, { entryId: 'wardens' }]))
  await settle()
  await act(async () => edit([...opened.picks, { entryId: 'wardens' }, { entryId: 'wardens' }]))
  await settle()
  expect(mocks.save.mock.calls.map(([save]) => save.data.expectedRevision)).toEqual(['list:2', 'list:2'])
})

it('says a device editor read no version when it opened a copy only the device held, so a restore since refuses it', async () => {
  mocks.engine = {}
  mocks.save.mockResolvedValue({ id: 'list', updatedAt: 200, revision: null })
  const opened = fetched(150)
  // Opened from the device's copy, which names no version, while another tab may restore the list.
  await show(opened)
  await act(async () => edit([...opened.picks, { entryId: 'wardens' }]))
  await settle()
  expect(mocks.save.mock.calls.map(([save]) => save.data.expectedRevision)).toEqual([null])
})

it('stays saved after restoring a version that holds the list as it is, which leaves the row and its answer as they were', async () => {
  mocks.engine = {}
  const opened = fetched(150)
  await show(opened, undefined, 'list:2')
  adoptRestored(150)
  // The reads after the restore answer the same copy, which the query cache hands back as the same object.
  await show(opened, undefined, 'list:2')
  expect([saving, reloads]).toEqual([false, 0])
})

it('sends an edit made before another tab restored a version holding the same list with the version it began on', async () => {
  mocks.save.mockResolvedValue({ id: 'list', updatedAt: 200, revision: 'list:4' })
  const opened = fetched(150)
  await show(opened, undefined, 'list:2')
  await act(async () => edit([...opened.picks, { entryId: 'wardens' }]))
  // The refetch lands inside the settle pause: the same list, under the restore's version.
  await show(opened, undefined, 'list:3')
  await settle()
  expect(mocks.save.mock.calls.map(([save]) => save.data.expectedRevision)).toEqual(['list:2'])
})

it('gives a reviewed setup change the edit session the editor saved its last edit in', async () => {
  mocks.save.mockResolvedValue({ id: 'list', updatedAt: 200, revision: 'list:3' })
  const opened = fetched(150)
  await show(opened, undefined, 'list:2')
  await act(async () => edit([...opened.picks, { entryId: 'wardens' }]))
  await settle()
  expect(nextSession().id).toBe(mocks.save.mock.calls[0]![0].data.session.id)
})

it('takes in the list a restore here left, though the device clock dated its own saves past the service', async () => {
  mocks.engine = {}
  // The device's clock runs ahead, so its save dates the list past the service's later restore.
  mocks.save.mockResolvedValue({ id: 'list', updatedAt: 5_000, revision: null })
  const opened = fetched(150)
  await show(opened, undefined, 'list:2')
  await act(async () => edit([...opened.picks, { entryId: 'wardens' }]))
  await settle()
  adoptRestored(1_000)
  await show(copy(1_000, false, [{ entryId: 'captain' }]), undefined, 'list:4')
  expect(reloads).toBe(1)
  // The page made the restore, so its next edit is never read as written before it.
  await act(async () => edit([{ entryId: 'captain' }, { entryId: 'guard' }]))
  await settle()
  expect(mocks.save.mock.calls.at(-1)![0].data.expectedRevision).toBe('list:4')
})
