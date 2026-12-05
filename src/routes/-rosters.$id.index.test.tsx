// @vitest-environment happy-dom
import { createMemoryHistory, createRootRoute, createRoute, createRouter, Outlet, RouterProvider } from '@tanstack/react-router'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'
import { Route } from './rosters.$id.index'

;(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true

// A list kept on this device is the page's lightest branch; what it draws is not what this test is about.
vi.mock('../client/features/rosters/RosterRouteViews', () => ({
  DeviceRoster: () => <p>Kept on this device</p>,
  GuestDraftRoster: () => null,
}))

it('lets Back reach the rosters while the roster page left behind draws once more without its match', async () => {
  // A back press while the page still hydrates drops the roster's match before React has finished drawing the roster
  // page, which then draws once from the dropped match. Drawn outside the outlet here, it outlives its match the same way.
  const RosterLeftBehind = Route.options.component!
  const rootRoute = createRootRoute({
    component: () => (
      <>
        <Outlet />
        <RosterLeftBehind />
      </>
    ),
  })
  const rosterRoute = Route.update({
    id: '/rosters/$id/',
    path: '/rosters/$id/',
    getParentRoute: () => rootRoute,
    // The list as the loader finds it kept on this device, without the server reads.
    loader: () => ({ editable: false, snapshot: false, onDevice: true }),
  } as never)
  const libraryRoute = createRoute({ getParentRoute: () => rootRoute, path: '/rosters', component: () => <h1>Rosters</h1> })
  const router = createRouter({
    routeTree: rootRoute.addChildren([rosterRoute, libraryRoute]),
    history: createMemoryHistory({ initialEntries: ['/rosters', '/rosters/kept'], initialIndex: 1 }),
  })
  await router.load()
  const container = document.createElement('div')
  const failures: unknown[] = []
  const root = createRoot(container, { onUncaughtError: (error) => failures.push(error) })
  await act(async () => root.render(<RouterProvider router={router} />))
  expect(container.textContent).toContain('Kept on this device')

  await act(async () => router.history.back())
  await act(async () => router.load())

  expect(failures).toEqual([])
  expect(container.innerHTML).toBe('<h1>Rosters</h1>')
  await act(async () => root.unmount())
})
