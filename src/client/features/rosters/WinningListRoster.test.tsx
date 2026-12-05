// @vitest-environment happy-dom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createMemoryHistory, createRootRoute, createRouter, RouterProvider } from '@tanstack/react-router'
import { act } from 'react'
import { hydrateRoot, type Root } from 'react-dom/client'
import { renderToString } from 'react-dom/server'
import { expect, it, vi } from 'vitest'
import { winningListQuery } from '../../queries'
import { WinningListRoster } from './WinningListRoster'

;(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true

// The header is what differs between server and browser; the builder under it reads a whole faction.
vi.mock('./ListBuilder', () => ({ ListBuilder: () => null }))
vi.mock('../../queries', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../queries')>()),
  factionQuery: () => ({ queryKey: ['faction'], queryFn: () => new Promise(() => {}) }),
}))

const LIST = 'winning-list'
const PATH = `/rosters/winning/${LIST}`
const found = {
  list: {
    id: LIST,
    name: 'Grand Tournament winner',
    catalogueId: 'necrons',
    detachmentIds: [],
    disposition: null,
    limit: 2000,
    placing: 1,
    record: '5-0',
    event: { name: 'Grand Tournament', url: null, date: '2026-11-01', rounds: 5, players: null, source: '40kstats' },
  },
  units: [],
  text: '',
}

/** The page as one side draws it: the server never sees history state, and the browser keeps it across a reload. */
async function winningListPage(historyState?: Record<string, unknown>) {
  const history = createMemoryHistory({ initialEntries: [PATH] })
  if (historyState) history.replace(PATH, historyState)
  const router = createRouter({ routeTree: createRootRoute({ component: () => <WinningListRoster id={LIST} /> }), history })
  await router.load()
  const client = new QueryClient()
  client.setQueryData(winningListQuery(LIST).queryKey, found as never)
  return (
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
    </QueryClientProvider>
  )
}

it('draws the back link as the server did, then names the tournament lists a reloaded page was opened from', async () => {
  const container = document.createElement('div')
  document.body.append(container)
  container.innerHTML = renderToString(await winningListPage())
  expect(container.textContent).toContain('Discover lists')
  const browserPage = await winningListPage({ fromWinningLists: true })
  const recovered: unknown[] = []

  let root: Root | undefined
  try {
    await act(async () => {
      root = hydrateRoot(container, browserPage, { onRecoverableError: (error) => recovered.push(error) })
    })
    expect(recovered).toEqual([])
    expect(container.textContent).toContain('Tournament lists')
  } finally {
    await act(async () => root?.unmount())
    container.remove()
  }
})
