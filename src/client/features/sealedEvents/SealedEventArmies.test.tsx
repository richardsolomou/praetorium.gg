// @vitest-environment happy-dom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createMemoryHistory, createRootRoute, createRouter, RouterProvider } from '@tanstack/react-router'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { TooltipProvider } from '@/components/ui/tooltip'
import type { Roster } from '../../../core/battle'
import { sealedEventArmy } from '../../../core/sealedEvent'
import { SealedEventArmies, type RevealedEntry } from './SealedEventArmies'

;(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true

type Sealed = { userId: string; roster: Roster | null }

const { capture, server } = vi.hoisted(() => ({
  capture: vi.fn(),
  // The service: the lists it holds now, and each read still waiting for its answer.
  server: { rosters: [] as Sealed[], reads: [] as { answer: () => void; fail: (error: Error) => void }[] },
}))
vi.mock('posthog-js', () => ({ posthog: { capture, captureException: () => {} } }))
vi.mock('../../functions', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../functions')>()),
  openRevealedSealedEventRosters: ({ data }: { data: { token: string; eventToken: string } }) =>
    new Promise<Sealed[]>((resolve, reject) => {
      if (data.token !== 'tournament' || data.eventToken !== 'event') return reject(new Error('That event is no longer available.'))
      server.reads.push({ answer: () => resolve(server.rosters.map((sealed) => ({ ...sealed }))), fail: reject })
    }),
}))
vi.mock('../../queries', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../queries')>()),
  factionIndexQuery: () => ({
    queryKey: ['faction-index'],
    queryFn: async () => ({ factions: [{ id: 'necrons', slug: 'necrons', displayName: 'Necrons' }] }),
  }),
  gameReferencesQuery: () => ({ queryKey: ['game-references'], queryFn: async () => ({ dispositions: [] }) }),
}))

const sealed = (name: string, catalogueId = 'space-marines'): Roster => ({
  name,
  text: '',
  built: {
    catalogueId,
    revision: 'r',
    limit: 1_000,
    detachment: 'Gladius Task Force',
    disposition: null,
    units: [{ key: 'u0', name: 'Captain', points: 80, models: 1, group: 'character', warlord: true }],
  },
})
const entry = (userId: string, name: string): RevealedEntry => ({
  userId,
  name,
  status: 'accepted',
  submitted: true,
  requiredLimit: null,
  teamId: null,
  dispositionOwed: false,
  warlordOwed: false,
  dropped: false,
  checkedIn: true,
  image: null,
  colour: null,
  joinedAt: 0,
  rosterName: 'Iron Tide',
  sealedLimit: 1_000,
  army: sealedEventArmy(sealed('Iron Tide')),
  armyFaction: { slug: 'space-marines', displayName: 'Space Marines', icon: null },
  sealedAt: 1_000,
})

/** A browser clipboard: an item is taken when the write starts, and holds the clipboard once its text arrives. */
class FakeClipboardItem {
  items: Record<string, Promise<Blob> | Blob>
  constructor(items: Record<string, Promise<Blob> | Blob>) {
    this.items = items
  }
  getType(type: string) {
    return Promise.resolve(this.items[type]!)
  }
}
const clipboard = {
  started: null as FakeClipboardItem | null,
  held: null as FakeClipboardItem | null,
  write: async ([item]: FakeClipboardItem[]) => {
    clipboard.started = item!
    await item!.getType('text/plain')
    clipboard.held = item!
  },
  writeText: async (text: string) => void (clipboard.held = new FakeClipboardItem({ 'text/plain': new Blob([text]) })),
}
const clipboardText = async () => (await clipboard.held?.getType('text/plain'))?.text()

beforeEach(() => {
  server.rosters = [
    { userId: 'ada', roster: sealed('Iron Tide') },
    { userId: 'bo', roster: sealed('Bo’s Host') },
  ]
  server.reads = []
  clipboard.started = null
  clipboard.held = new FakeClipboardItem({ 'text/plain': new Blob(['Copied earlier']) })
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: clipboard })
  vi.stubGlobal('ClipboardItem', FakeClipboardItem)
})
afterEach(() => {
  vi.unstubAllGlobals()
  capture.mockClear()
  delete window.PraetoriumNative
})

/** The tournament page's rosters section as a reader on the web sees it, revealed with Ada's and Bo's lists. */
async function tournament() {
  const rootRoute = createRootRoute({
    component: () => (
      <TooltipProvider>
        <SealedEventArmies
          token="tournament"
          eventToken="event"
          event="Autumn Open"
          groups={[{ key: 'all', entries: [entry('ada', 'Ada'), entry('bo', 'Bo')] }]}
          viewerId={null}
          revealedBy={null}
          label={(revealed) => revealed.name}
          canUnseal={false}
          dropBy={null}
          onSimulate={null}
        />
      </TooltipProvider>
    ),
  })
  const router = createRouter({ routeTree: rootRoute, history: createMemoryHistory({ initialEntries: ['/'] }) })
  await router.load()
  const container = document.createElement('div')
  const root = createRoot(container)
  await act(async () =>
    root.render(
      <QueryClientProvider client={new QueryClient()}>
        <RouterProvider router={router} />
      </QueryClientProvider>,
    ),
  )
  const adaButton = () => container.querySelector<HTMLButtonElement>('button[aria-label$="Ada’s list"]')!
  return {
    container,
    adaButton,
    // The tap alone, with the service's answer still to come.
    tapCopyAda: () => act(() => adaButton().click()),
    unmount: () => act(() => root.unmount()),
  }
}

/** Lets every promise a read's answer released run to its end, with no timers involved. */
const settle = (answer: () => void) =>
  act(async () => {
    answer()
    for (let turn = 0; turn < 50; turn++) await Promise.resolve()
  })

const copied = { format: 'readable', source: 'tournament' }

it('copies one revealed list, starting the clipboard write during the tap while the read is still on its way', async () => {
  const page = await tournament()
  page.tapCopyAda()
  expect(clipboard.started).not.toBeNull()
  expect(await clipboardText()).toBe('Copied earlier')

  await settle(() => server.reads[0]!.answer())
  const text = await clipboardText()
  expect(text).toMatch(/^Iron Tide \(80 Points\)\n\nSpace Marines\nGladius Task Force/)
  expect(text).not.toMatch(/=====|Autumn Open|Bo’s Host/)
  expect(page.adaButton().getAttribute('aria-label')).toBe('Copied Ada’s list')
  expect(capture).toHaveBeenCalledWith('roster_export_copied', copied)
  page.unmount()
})

it('copies the replacement once the list is sealed again, under its own faction, though the page has not read the event since', async () => {
  const page = await tournament()
  page.tapCopyAda()
  await settle(() => server.reads[0]!.answer())

  // The page still shows Ada's Space Marines; the list sealed since fields Necrons.
  server.rosters = [
    { userId: 'ada', roster: sealed('Iron Tide Reforged', 'necrons') },
    { userId: 'bo', roster: sealed('Bo’s Host') },
  ]
  page.tapCopyAda()
  await settle(() => server.reads[1]!.answer())
  const text = await clipboardText()
  expect(text).toMatch(/^Iron Tide Reforged \(80 Points\)\n\nNecrons\n/)
  expect(text).not.toMatch(/Space Marines/)
  page.unmount()
})

it('says the copy failed and keeps what the clipboard held when the read fails', async () => {
  const page = await tournament()
  page.tapCopyAda()
  await settle(() => server.reads[0]!.fail(new Error('Failed to fetch')))
  expect(await clipboardText()).toBe('Copied earlier')
  expect(page.container.querySelector('[role="alert"]')?.textContent).toBe('Copy failed. Try again.')
  expect(page.adaButton().getAttribute('aria-label')).toBe('Copy Ada’s list')
  expect(capture).not.toHaveBeenCalledWith('roster_export_copied', copied)
  page.unmount()
})

it('refuses a list the service no longer holds, copying nothing', async () => {
  const page = await tournament()
  server.rosters = [{ userId: 'bo', roster: sealed('Bo’s Host') }]
  page.tapCopyAda()
  await settle(() => server.reads[0]!.answer())
  expect(await clipboardText()).toBe('Copied earlier')
  expect(page.container.querySelector('[role="alert"]')?.textContent).toBe('This roster can’t be copied right now.')
  expect(capture).not.toHaveBeenCalledWith('roster_export_copied', copied)
  page.unmount()
})

it('in the app, reads the list afresh on the tap and starts the clipboard write during it, one list at a time', async () => {
  window.PraetoriumNative = { bridgeVersion: 3 }
  const page = await tournament()
  // Nothing is read ahead of the tap, so a list sealed again since the page loaded is the one copied.
  expect(server.reads).toHaveLength(0)
  server.rosters = [
    { userId: 'ada', roster: sealed('Iron Tide Reforged') },
    { userId: 'bo', roster: sealed('Bo’s Host') },
  ]
  page.tapCopyAda()
  expect(clipboard.started).not.toBeNull()
  const boButton = page.container.querySelector<HTMLButtonElement>('button[aria-label$="Bo’s list"]')!
  const copyRosters = [...page.container.querySelectorAll('button')].find((button) => button.textContent?.includes('Copy rosters'))!
  expect(boButton.disabled).toBe(true)
  expect(copyRosters.disabled).toBe(true)

  await settle(() => server.reads[0]!.answer())
  expect(await clipboardText()).toMatch(/^Iron Tide Reforged \(80 Points\)\n/)
  expect(boButton.disabled).toBe(false)
  expect(copyRosters.disabled).toBe(false)
  expect(capture).toHaveBeenCalledWith('roster_export_copied', copied)
  page.unmount()
})
