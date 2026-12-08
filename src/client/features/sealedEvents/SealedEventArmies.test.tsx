// @vitest-environment happy-dom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, cloneElement, type ReactElement, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { Roster } from '../../../core/battle'
import { sealedEventArmy } from '../../../core/sealedEvent'
import { SealedEventArmies, type RevealedEntry } from './SealedEventArmies'

;(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const { capture, openRosters } = vi.hoisted(() => ({
  capture: vi.fn(),
  // The service's revealed lists, read directly: each test answers each read in turn.
  openRosters: vi.fn<() => Promise<{ userId: string; roster: Roster | null }[]>>(),
}))
vi.mock('posthog-js', () => ({ posthog: { capture, captureException: () => {} } }))
vi.mock('../../functions', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../functions')>()),
  openRevealedSealedEventRosters: openRosters,
}))
vi.mock('../../queries', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../queries')>()),
  factionIndexQuery: () => ({ queryKey: ['faction-index'], queryFn: async () => ({ factions: [] }) }),
  gameReferencesQuery: () => ({ queryKey: ['game-references'], queryFn: async () => ({ dispositions: [] }) }),
}))
// A row's icon actions without their tooltips, and no roster page to link to.
vi.mock('./SealedEventEntrants', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./SealedEventEntrants')>()),
  IconAction: ({ trigger, children }: { trigger: ReactElement; children: ReactNode }) => cloneElement(trigger, {}, children),
  ViewRosterButton: () => null,
}))

const sealed = (name: string): Roster => ({
  name,
  text: '',
  built: {
    catalogueId: 'space-marines',
    revision: 'r',
    limit: 1_000,
    detachment: 'Gladius Task Force',
    disposition: null,
    units: [{ key: 'u0', name: 'Captain', points: 80, models: 1, group: 'character', warlord: true }],
  },
})
const entry = (userId: string, name: string, sealedAt: number): RevealedEntry => ({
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
  sealedAt,
})

const clipboard = { text: '', write: vi.fn(), writeText: vi.fn() }
beforeEach(() => {
  clipboard.text = ''
  clipboard.writeText.mockImplementation(async (text: string) => void (clipboard.text = text))
  clipboard.write.mockImplementation(async ([item]: { items: Record<string, Promise<Blob>> }[]) => {
    clipboard.text = await (await item!.items['text/plain']!).text()
  })
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: clipboard })
  vi.stubGlobal(
    'ClipboardItem',
    class {
      items: Record<string, Promise<Blob>>
      constructor(items: Record<string, Promise<Blob>>) {
        this.items = items
      }
    },
  )
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.clearAllMocks()
})

/** The rosters section with Ada's list sealed at `sealedAt`, and a tap on its Copy list button. */
function tournament() {
  const client = new QueryClient()
  const container = document.createElement('div')
  const root = createRoot(container)
  const show = (sealedAt: number) =>
    act(() =>
      root.render(
        <QueryClientProvider client={client}>
          <SealedEventArmies
            token="tournament"
            eventToken="event"
            event="Autumn Open"
            groups={[{ key: 'all', entries: [entry('ada', 'Ada', sealedAt), entry('bo', 'Bo', 1_000)] }]}
            viewerId={null}
            revealedBy={null}
            label={(revealed) => revealed.name}
            canUnseal={false}
            dropBy={null}
            onSimulate={null}
          />
        </QueryClientProvider>,
      ),
    )
  const copyAda = () =>
    act(async () => {
      container.querySelector<HTMLButtonElement>('button[aria-label="Copy Ada’s list"]')!.click()
      await new Promise((resolve) => setTimeout(resolve, 0))
    })
  return { container, show, copyAda, unmount: () => act(() => root.unmount()) }
}

const copies = () => capture.mock.calls.filter(([event]) => event === 'roster_export_copied').length

it('copies a revealed list, then the replacement once it is sealed again, and never the list from before', async () => {
  const page = tournament()
  page.show(1_000)
  openRosters.mockResolvedValueOnce([
    { userId: 'ada', roster: sealed('Iron Tide') },
    { userId: 'bo', roster: sealed('Bo’s Host') },
  ])
  await page.copyAda()
  expect(clipboard.text).toMatch(/^Iron Tide \(80 Points\)\n\nSpace Marines\nGladius Task Force/)
  expect(clipboard.text).not.toMatch(/=====|Autumn Open/)

  // The organizer unsealed it and Ada sealed a replacement: the list is read again, not copied from before.
  page.show(2_000)
  openRosters.mockResolvedValueOnce([
    { userId: 'ada', roster: sealed('Iron Tide Reforged') },
    { userId: 'bo', roster: sealed('Bo’s Host') },
  ])
  await page.copyAda()
  expect(clipboard.text).toMatch(/^Iron Tide Reforged \(80 Points\)\n/)
  expect(copies()).toBe(2)

  // Sealed again while the service can't be reached: the copy fails rather than handing over the earlier list.
  page.show(3_000)
  openRosters.mockRejectedValueOnce(new Error('Failed to fetch'))
  await page.copyAda()
  expect(clipboard.text).toMatch(/^Iron Tide Reforged \(80 Points\)\n/)
  expect(page.container.textContent).toContain('Copy failed. Try again.')
  expect(copies()).toBe(2)
  expect(openRosters).toHaveBeenCalledTimes(3)
  page.unmount()
})

it('refuses a list the service no longer holds, copying nothing', async () => {
  const page = tournament()
  page.show(1_000)
  openRosters.mockResolvedValueOnce([{ userId: 'bo', roster: sealed('Bo’s Host') }])
  await page.copyAda()
  expect(clipboard.text).toBe('')
  expect(page.container.textContent).toContain('This roster can’t be copied right now.')
  expect(copies()).toBe(0)
  page.unmount()
})
