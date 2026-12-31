// @vitest-environment happy-dom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createMemoryHistory, createRootRoute, createRouter, RouterProvider } from '@tanstack/react-router'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'
import { PlayerHome } from './PlayerHome'

;(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const NECRONS = {
  id: 'necrons',
  slug: 'necrons',
  name: 'Xenos - Necrons',
  displayName: 'Necrons',
  icon: null,
  edition: null,
  isDefault: true,
  detachments: [],
}
const army = {
  roster: { id: 'alpha', name: 'Alpha', catalogueId: 'necrons', detachmentIds: [], limit: 2_000, pointsBudget: null, unitCount: 0 },
  faction: NECRONS,
  points: 0,
  problem: null,
  label: 'Alpha',
}

const service = vi.hoisted(() => ({ homeRosters: (): Promise<unknown> => new Promise(() => {}) }))
// The service: it answers the rosters as the test says, and every other read of the page never arrives.
vi.mock('../../functions', async (importOriginal) => ({
  ...Object.fromEntries(
    Object.entries(await importOriginal<Record<string, unknown>>()).map(([name, value]) => [
      name,
      typeof value === 'function' ? () => new Promise(() => {}) : value,
    ]),
  ),
  homeRosters: () => service.homeRosters(),
  factionIndex: async () => ({ revision: 'rules', factions: [NECRONS] }),
}))

const STATES = ['Loading your rosters…', 'Could not load rosters', 'What do you play?', 'Last roster you worked on']

it.each([
  ['asks a player with none for a faction', { count: 0, rosters: [] }, 'What do you play?'],
  ['leads with the last one worked on', { count: 1, rosters: [army] }, 'Last roster you worked on'],
])('waits for the rosters, offers another try when they fail, then %s', async (_name, answer, shown) => {
  let fail!: (error: Error) => void
  service.homeRosters = () => new Promise((_resolve, reject) => (fail = reject))
  const router = createRouter({
    routeTree: createRootRoute({ component: () => <PlayerHome me={{ id: 'player', name: 'Player' } as never} now={0} /> }),
    history: createMemoryHistory(),
  })
  await router.load()
  const container = document.body.appendChild(document.createElement('div'))
  const root = createRoot(container)
  const states = () => STATES.filter((text) => container.textContent?.includes(text))
  const settled = (expected: string) => vi.waitFor(() => act(async () => expect(states()).toEqual([expected])))
  await act(async () =>
    root.render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <RouterProvider router={router} />
      </QueryClientProvider>,
    ),
  )
  await settled('Loading your rosters…')

  await act(async () => fail(new TypeError('Failed to fetch')))
  await settled('Could not load rosters')

  service.homeRosters = async () => answer
  await act(async () => [...container.querySelectorAll('button')].find((button) => button.textContent === 'Try again')!.click())
  await settled(shown)
  await act(async () => root.unmount())
})
