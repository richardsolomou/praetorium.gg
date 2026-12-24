// @vitest-environment happy-dom
import { dehydrate, hydrate, QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createMemoryHistory, createRootRoute, createRoute, createRouter, RouterProvider } from '@tanstack/react-router'
import { act } from 'react'
import { hydrateRoot, type Root } from 'react-dom/client'
import { renderToString } from 'react-dom/server'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { meQuery } from '../../queries'
import { loadLibrary } from './libraryRouteData'
import { RosterLibraryPage } from './RosterLibraryPage'

;(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const ROSTER = {
  id: 'alpha',
  name: 'Alpha',
  automaticName: false,
  catalogueId: 'necrons',
  detachmentIds: [],
  disposition: null,
  limit: 2000,
  pointsBudget: null,
  waivedRules: [],
  visibility: 'private',
  locked: false,
  archived: false,
  baseRosterId: null,
  unitCount: 3,
  createdAt: 1,
  updatedAt: 1,
}
const NECRONS = { id: 'necrons', slug: 'necrons', name: 'Necrons', displayName: 'Necrons', icon: null, isDefault: true, detachments: [] }
/** The reads that fail while the server draws the page; they answer the browser afterwards. */
const failing = vi.hoisted(() => new Set<string>())

// The server: it answers the library's own reads, and every other read of the page never arrives.
vi.mock('../../functions', async (importOriginal) => {
  const silent = Object.fromEntries(
    Object.entries(await importOriginal<Record<string, unknown>>()).map(([name, value]) => [
      name,
      typeof value === 'function' ? () => new Promise(() => {}) : value,
    ]),
  )
  const answer = (name: string, data: () => unknown) => async () => {
    if (failing.has(name)) throw new Error(`${name} failed`)
    return data()
  }
  return {
    ...silent,
    savedRosterSummaries: answer('summaries', () => [ROSTER]),
    savedRosterPage: answer('points', () => [{ id: 'alpha', points: 1985, problem: null, label: 'Alpha', changes: 0, differences: null }]),
    rosterTags: answer('tags', () => ({ tagged: {} })),
    factionIndex: answer('factions', () => ({ revision: 'rules', battleSizes: {}, factions: [NECRONS] })),
    gameReferences: answer('references', () => ({ dispositions: [] })),
  }
})

const newClient = () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  client.setQueryData(meQuery().queryKey, { id: 'player', name: 'Player' } as never)
  return client
}

async function drawn(client: QueryClient, sent: boolean) {
  const rootRoute = createRootRoute()
  const library = createRoute({
    getParentRoute: () => rootRoute,
    path: '/rosters',
    component: () => <RosterLibraryPage search={{}} sort="updated-desc" sent={sent} />,
  })
  const history = createMemoryHistory({ initialEntries: ['/rosters'] })
  const router = createRouter({ routeTree: rootRoute.addChildren([library]), history })
  await router.load()
  return (
    <QueryClientProvider client={client}>
      <RouterProvider router={router as never} />
    </QueryClientProvider>
  )
}

const container = document.createElement('div')
let root: Root | undefined
/** What the server sends, then the same page in a browser that holds only what came with it. */
async function open() {
  const server = newClient()
  const sent = await loadLibrary(server, 'updated-desc')
  container.innerHTML = renderToString(await drawn(server, sent))
  const first = container.textContent ?? ''
  failing.clear()
  const browser = newClient()
  hydrate(browser, dehydrate(server))
  const page = await drawn(browser, sent)
  const recovered: unknown[] = []
  await act(async () => {
    root = hydrateRoot(container, page, { onRecoverableError: (error) => recovered.push(error) })
  })
  expect(recovered).toEqual([])
  return { first, row: () => container.querySelector('[data-roster="Alpha"]')?.textContent }
}
const settled = (check: () => void) =>
  vi.waitFor(async () => {
    await act(async () => {})
    check()
  })

beforeEach(() => {
  vi.stubEnv('SSR', true)
  document.body.append(container)
})
afterEach(async () => {
  await act(async () => root?.unmount())
  container.remove()
  failing.clear()
  vi.unstubAllEnvs()
})

it('draws the rows it was sent and keeps them as it hydrates', async () => {
  const { first, row } = await open()
  expect(first).toContain('Alpha')
  expect(first).toContain('1985/2000')
  expect(row()).toContain('1985/2000')
})

it('fills its placeholders in where the library was not sent', async () => {
  failing.add('tags')
  const { first, row } = await open()
  expect(first).toContain('Loading your rosters…')
  await settled(() => expect(row()).toContain('1985/2000'))
})

it('adds the points where only they were missing', async () => {
  failing.add('points')
  const { first, row } = await open()
  expect(first).toContain('Alpha')
  expect(first).not.toContain('1985')
  await settled(() => expect(row()).toContain('1985/2000'))
})
