// @vitest-environment happy-dom
import { createMemoryHistory, createRootRoute, createRouter, RouterContextProvider } from '@tanstack/react-router'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it } from 'vitest'
import { Route } from './rosters.$id.index'

;(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true

it('draws nothing, rather than failing, once the router has dropped the roster’s match', async () => {
  // A navigation that lands while the page hydrates, such as a back press during a reload, clears the match first.
  const rootRoute = createRootRoute()
  const rosterRoute = Route.update({ id: '/rosters/$id/', path: '/rosters/$id/', getParentRoute: () => rootRoute } as never)
  const router = createRouter({
    routeTree: rootRoute.addChildren([rosterRoute]),
    history: createMemoryHistory({ initialEntries: ['/rosters'] }),
  })
  await router.load()
  const RosterRoute = Route.options.component!
  const container = document.createElement('div')
  const failures: unknown[] = []
  const root = createRoot(container, { onUncaughtError: (error) => failures.push(error) })

  await act(async () =>
    root.render(
      <RouterContextProvider router={router}>
        <RosterRoute />
      </RouterContextProvider>,
    ),
  )

  expect(failures).toEqual([])
  expect(container.innerHTML).toBe('')
  await act(async () => root.unmount())
})
