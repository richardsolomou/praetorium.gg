// @vitest-environment happy-dom
import { createMemoryHistory, createRootRoute, createRoute, createRouter, Outlet, RouterProvider } from '@tanstack/react-router'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it } from 'vitest'
import { Route } from './rosters.$id.index'

;(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true

it('lets the destination draw while the roster page left behind draws once more without its match', async () => {
  // A navigation that lands while the page hydrates, such as a back press during a reload, drops the roster's match
  // from the router before React has finished drawing the roster page, which then draws once from the dropped match.
  const RosterLeftBehind = Route.options.component!
  const rootRoute = createRootRoute({
    component: () => (
      <>
        <Outlet />
        <RosterLeftBehind />
      </>
    ),
  })
  const rosterRoute = Route.update({ id: '/rosters/$id/', path: '/rosters/$id/', getParentRoute: () => rootRoute } as never)
  const libraryRoute = createRoute({ getParentRoute: () => rootRoute, path: '/rosters', component: () => <h1>Rosters</h1> })
  const router = createRouter({
    routeTree: rootRoute.addChildren([rosterRoute, libraryRoute]),
    history: createMemoryHistory({ initialEntries: ['/rosters'] }),
  })
  await router.load()
  const container = document.createElement('div')
  const failures: unknown[] = []
  const root = createRoot(container, { onUncaughtError: (error) => failures.push(error) })

  await act(async () => root.render(<RouterProvider router={router} />))

  expect(failures).toEqual([])
  expect(container.innerHTML).toBe('<h1>Rosters</h1>')
  await act(async () => root.unmount())
})
