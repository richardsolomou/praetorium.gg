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
    unitCount: 0,
    datasheets: [],
    fielded: [],
    points: 0,
    reportedPoints: null,
    problem: null,
    placing: 1,
    record: '5-0',
    event: { name: 'Grand Tournament', url: null, date: '2026-11-01', rounds: 5, players: null, source: '40kstats' },
  },
  units: [],
  text: '',
}

// The server: the list as the winning-list read returns it; the faction behind the builder never needs to arrive.
vi.mock('../../functions', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../functions')>()),
  winningList: async () => found,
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
  ['the tournament lists', { fromWinningLists: true }, 'Tournament lists', 'source=tournament'],
  [
    'a filtered Discover',
    { fromWinningLists: true, discoverySearch: { source: 'tournament', q: 'Szarekh' } },
    'Discover lists',
    'q=Szarekh',
  ],
])('draws the back link as the server did, then returns a reloaded page to %s', async (_from, historyState, label, filter) => {
  const container = document.createElement('div')
  document.body.append(container)
  container.innerHTML = renderToString(await winningListPage())
  expect(container.querySelector('a[href^="/rosters?"]')?.textContent).toContain('Discover lists')
  const browserPage = await winningListPage(historyState)
  const recovered: unknown[] = []

  let root: Root | undefined
  try {
    await act(async () => {
      root = hydrateRoot(container, browserPage, { onRecoverableError: (error) => recovered.push(error) })
    })
    expect(recovered).toEqual([])
    const back = container.querySelector('a[href^="/rosters?"]')
    expect([back?.textContent, back?.getAttribute('href')]).toEqual([expect.stringContaining(label), expect.stringContaining(filter)])
  } finally {
    await act(async () => root?.unmount())
    container.remove()
  }
})
