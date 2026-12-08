// @vitest-environment happy-dom
import { createMemoryHistory, createRootRoute, createRoute, createRouter, RouterProvider } from '@tanstack/react-router'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { beforeEach, expect, it, vi } from 'vitest'
import { NotFoundPage } from './NotFoundPage'

;(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const notFoundPage = vi.hoisted(() => vi.fn())
vi.mock('../routeErrors', () => ({ notFoundPage }))

beforeEach(() => notFoundPage.mockClear())

/** A missing page under a router whose rosters page waits on its loader until `release`, so leaving can be held pending. */
async function missingPage(path: string) {
  let release!: () => void
  const held = new Promise<void>((resolve) => {
    release = () => resolve()
  })
  const rootRoute = createRootRoute({ notFoundComponent: NotFoundPage })
  const rostersRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: '/rosters',
    loader: () => held,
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
  const heading = () => container.querySelector('h1')?.textContent
  const reported = () => notFoundPage.mock.calls.map(([pathname]) => pathname)
  return { router, root, release, heading, reported }
}

it('keeps a missing page as it was, and reports nothing more, while the page it leaves for loads', async () => {
  const { router, root, release, heading, reported } = await missingPage('/battles/missing')
  expect(heading()).toBe('No such battle')

  let arrival!: Promise<void>
  await act(async () => {
    arrival = router.navigate({ href: '/rosters' })
  })
  expect(heading()).toBe('No such battle')
  expect(reported()).toEqual(['/battles/missing'])

  await act(async () => {
    release()
    await arrival
  })
  expect(heading()).toBe('Rosters')
  expect(reported()).toEqual(['/battles/missing'])
  await act(async () => root.unmount())
})

it('draws and reports each missing page when one leads to another', async () => {
  const { router, root, heading, reported } = await missingPage('/battles/missing')

  await act(async () => router.navigate({ href: '/groups/missing' }))

  expect(heading()).toBe('No such group')
  expect(reported()).toEqual(['/battles/missing', '/groups/missing'])
  await act(async () => root.unmount())
})
