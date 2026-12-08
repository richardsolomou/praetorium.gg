// @vitest-environment happy-dom
import { createMemoryHistory, createRootRoute, createRoute, createRouter, notFound, RouterProvider } from '@tanstack/react-router'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { beforeEach, expect, it, vi } from 'vitest'
import { NotFoundPage } from './NotFoundPage'

;(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const capture = vi.hoisted(() => vi.fn())
vi.mock('posthog-js', () => ({ posthog: { capture, captureException: vi.fn(), __loaded: true } }))

beforeEach(() => capture.mockClear())

/**
 * A page under a router with one real page, the rosters list, whose loader can be held until `release` or made to find
 * nothing with `remove`. An address reported as missing keeps only the words a route spells out, so `/battles/missing`
 * arrives as `/:id/:id`.
 */
async function pageAt(path: string) {
  let held = Promise.resolve()
  let removed = false
  const rootRoute = createRootRoute({ notFoundComponent: NotFoundPage })
  const rostersRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: '/rosters',
    loader: () => {
      if (removed) throw notFound()
      return held
    },
    // Nothing kept once left, so coming back always asks the loader again.
    gcTime: 0,
    component: () => <h1>Rosters</h1>,
  })
  const router = createRouter({
    routeTree: rootRoute.addChildren([rostersRoute]),
    history: createMemoryHistory({ initialEntries: [path] }),
  })
  await router.load()
  const container = document.createElement('div')
  const root = createRoot(container)
  await act(async () => root.render(<RouterProvider router={router} />))
  const hold = () => {
    let release!: () => void
    held = new Promise<void>((resolve) => {
      release = () => resolve()
    })
    return () => release()
  }
  const remove = () => {
    removed = true
  }
  const heading = () => container.querySelector('h1')?.textContent
  const reported = () => capture.mock.calls.filter(([event]) => event === 'page_not_found').map(([, properties]) => properties.path)
  return { router, root, hold, remove, heading, reported }
}

it('keeps a missing page as it was, and reports nothing more, while the page it leaves for loads', async () => {
  const { router, root, hold, heading, reported } = await pageAt('/battles/missing')
  expect(heading()).toBe('No such battle')

  const release = hold()
  let arrival!: Promise<void>
  await act(async () => {
    arrival = router.navigate({ href: '/rosters' })
  })
  expect(heading()).toBe('No such battle')
  expect(reported()).toEqual(['/:id/:id'])

  await act(async () => {
    release()
    await arrival
  })
  expect(heading()).toBe('Rosters')
  expect(reported()).toEqual(['/:id/:id'])
  await act(async () => root.unmount())
})

it('draws and reports a missing page reached from a working one as itself', async () => {
  const { router, root, heading, reported } = await pageAt('/rosters')

  await act(async () => router.navigate({ href: '/battles/missing' }))

  expect(heading()).toBe('No such battle')
  expect(reported()).toEqual(['/:id/:id'])
  await act(async () => root.unmount())
})

it('draws and reports each missing page when one leads to another', async () => {
  const { router, root, heading, reported } = await pageAt('/battles/missing')

  await act(async () => router.navigate({ href: '/rosters/missing' }))

  expect(heading()).toBe('No such roster')
  expect(reported()).toEqual(['/:id/:id', '/rosters/:id'])
  await act(async () => root.unmount())
})

it('draws and reports a page that went missing after it was left for a missing one', async () => {
  const { router, root, remove, heading, reported } = await pageAt('/rosters')
  await act(async () => router.navigate({ href: '/battles/missing' }))

  remove()
  await act(async () => router.navigate({ href: '/rosters' }))

  expect(heading()).toBe('No such roster')
  expect(reported()).toEqual(['/:id/:id', '/rosters'])
  await act(async () => root.unmount())
})
