// @vitest-environment happy-dom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createMemoryHistory, createRootRoute, createRouter, RouterProvider } from '@tanstack/react-router'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'
import { RosterDiscoveryPage } from './RosterDiscoveryPage'

;(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const faction = (id: string) => ({
  id,
  slug: id,
  name: `Xenos - ${id}`,
  displayName: id,
  icon: `/icons/${id}`,
  isDefault: true,
  edition: null,
  detachments: [],
})
const list = (catalogueId: string, updatedAt: number) => ({
  roster: { id: `${catalogueId}-${updatedAt}`, name: catalogueId, catalogueId, updatedAt, detachmentIds: [], limit: 2_000 },
  owner: null,
})

// The service: trending holds a second page, and a newer recent list the page does not show until trending is read out.
vi.mock('../../functions', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../functions')>()),
  me: async () => null,
  factionIndex: async () => ({ revision: 'r', factions: [faction('necrons'), faction('orks')] }),
  gameReferences: () => new Promise(() => {}),
  discoverCounts: () => new Promise(() => {}),
  discoverTrendingRosters: async () => ({
    rows: Array.from({ length: 10 }, (_, at) => ({
      source: 'community',
      key: `community:necrons-${at}`,
      at,
      entry: list('necrons', at),
    })),
    nextCursor: { page: 2 },
  }),
  discoverRosters: async () => ({ rosters: [list('orks', 99)], nextCursor: null, total: 1 }),
  discoverPlayedArmies: async () => ({ armies: [], nextCursor: null }),
  discoverTournamentLists: async () => ({ lists: [], nextCursor: null, checking: false }),
}))
vi.mock('./VirtualRosterRows', () => ({
  VirtualRosterRows: ({ rows }: { rows: { key: string }[] }) => <ul>{rows.map(({ key }) => key)}</ul>,
}))

it('shows only the armies of the lists on the page in its header', async () => {
  const router = createRouter({
    routeTree: createRootRoute({ component: () => <RosterDiscoveryPage view="discover" search={{ order: 'trending' }} /> }),
    history: createMemoryHistory(),
  })
  await router.load()
  const container = document.body.appendChild(document.createElement('div'))
  const root = createRoot(container)
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  await act(async () =>
    root.render(
      <QueryClientProvider client={client}>
        <RouterProvider router={router} />
      </QueryClientProvider>,
    ),
  )
  await vi.waitFor(() => act(async () => expect(container.textContent).toContain('community:necrons-0')))
  expect(client.isFetching({ queryKey: ['discovered-rosters'] })).toBe(0)
  const header = container.querySelector('[data-header-art]')!.outerHTML
  expect({ necrons: header.includes('/icons/necrons'), orks: header.includes('/icons/orks') }).toEqual({ necrons: true, orks: false })
  await act(async () => root.unmount())
})
