// @vitest-environment happy-dom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createMemoryHistory, createRootRouteWithContext, createRouter, RouterProvider } from '@tanstack/react-router'
import { act } from 'react'
import { hydrateRoot, type Root } from 'react-dom/client'
import { renderToString } from 'react-dom/server'
import { expect, it, vi } from 'vitest'
import type { winningList } from '../../functions'
import { Route } from '../../../routes/rosters.winning.$listId'

;(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const LIST = '0123456789abcdef0123456789abcdef'
const PATH = `/rosters/winning/${LIST}`
const found: Awaited<ReturnType<typeof winningList>> = {
  list: {
    id: LIST,
    name: 'Grand Tournament winner',
    catalogueId: 'necrons',
    detachmentIds: [],
    disposition: null,
    limit: 2000,
    unitCount: 1,
    datasheets: [{ id: 'necron-warriors', name: 'Necron Warriors', models: [10] }],
    fielded: [{ entryId: 'necron-warriors', models: 10, wargear: {}, enhancements: [], unit: 0 }],
    points: 90,
    reportedPoints: null,
    problem: null,
    placing: 1,
    record: '5-0',
    event: { name: 'Grand Tournament', url: null, date: '2026-11-01', rounds: 5, players: null, source: '40kstats' },
  },
  units: [{ entryId: 'necron-warriors', models: 10 }],
  price: null,
  text: 'Grand Tournament winner (90 points)\n\nNecrons\nStrike Force (2000 points)\n\nBATTLELINE\n\nNecron Warriors (90 points)\n  • 10x Necron Warrior',
}

// The server: the list as the winning-list read returns it; the faction behind the builder never needs to arrive.
vi.mock('../../functions', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../functions')>()),
  winningList: async ({ data }: { data: { id: string } }) => {
    if (data.id !== LIST) throw new Error('That list is no longer available.')
    return found
  },
  faction: () => new Promise(() => {}),
}))
// The header is what differs between server and browser; the builder under it reads a whole faction.
vi.mock('./ListBuilder', () => ({ ListBuilder: () => null }))

/** The page as one side draws it: the server never sees history state, and the browser keeps it across a reload. */
async function winningListPage(historyState?: Record<string, unknown>) {
  const history = createMemoryHistory({ initialEntries: [PATH] })
  if (historyState) history.replace(PATH, historyState)
  const rootRoute = createRootRouteWithContext<{ queryClient: QueryClient }>()()
  const listRoute = Route.update({
    id: '/rosters/winning/$listId',
    path: '/rosters/winning/$listId',
    getParentRoute: () => rootRoute,
  } as never)
  const queryClient = new QueryClient()
  const router = createRouter({ routeTree: rootRoute.addChildren([listRoute]), history, context: { queryClient } })
  await router.load()
  return (
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>
  )
}

it.each([
  ['the tournament lists', { fromWinningLists: true }, 'Tournament lists', { view: 'discover', source: 'tournament' }],
  [
    'a filtered Discover',
    { fromWinningLists: true, discoverySearch: { source: 'played,tournament', faction: 'necrons', q: 'Szarekh' } },
    'Discover lists',
    { view: 'discover', source: 'played,tournament', faction: 'necrons', q: 'Szarekh' },
  ],
  ['Saved', { fromWinningLists: true, fromSaved: true, discoverySearch: {} }, 'Saved lists', { view: 'saved' }],
])('draws the back link as the server did, then returns a reloaded page to %s', async (_from, historyState, label, destination) => {
  const container = document.createElement('div')
  document.body.append(container)
  container.innerHTML = renderToString(await winningListPage())
  expect(container.querySelector('a[href^="/rosters?"]')?.textContent).toContain('Discover lists')
  const browserPage = await winningListPage(historyState)
  const recovered: unknown[] = []
  // React reports a text mismatch as a recoverable error, but only logs one in an attribute, such as the link's address.
  const logged = vi.spyOn(console, 'error').mockImplementation(() => {})

  let root: Root | undefined
  try {
    await act(async () => {
      root = hydrateRoot(container, browserPage, { onRecoverableError: (error) => recovered.push(error) })
    })
    expect(recovered).toEqual([])
    expect(logged.mock.calls.filter((call) => /hydrat/i.test(String(call[0])))).toEqual([])
    const back = container.querySelector('a[href^="/rosters?"]')
    const search = Object.fromEntries(new URL(back?.getAttribute('href') ?? '', 'https://praetorium.test').searchParams)
    expect([back?.textContent?.trim(), search]).toEqual([label, destination])
  } finally {
    await act(async () => root?.unmount())
    container.remove()
    logged.mockRestore()
  }
})
