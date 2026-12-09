// @vitest-environment happy-dom
import { createMemoryHistory, createRootRoute, createRouter, RouterProvider } from '@tanstack/react-router'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'
import { GlobalSearch, GlobalSearchProvider } from './GlobalSearch'

;(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true

vi.mock('posthog-js', () => ({ posthog: { capture: vi.fn(), captureException: vi.fn(), __loaded: true } }))

// Nothing typed asks for nothing, so search answers with no results and no service behind it.
vi.mock('./useGlobalSearch', () => ({
  useGlobalSearch: (query: string) => ({
    query,
    typingSettled: true,
    data: [],
    isPending: false,
    isFetching: false,
    isError: false,
    refetch: async () => {},
  }),
}))

// The results chunk fails to download, as it does when the connection drops, until the connection comes back.
const connection = vi.hoisted(() => ({ online: false }))
vi.mock('./SearchResults', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./SearchResults')>()
  return {
    get SearchResults() {
      if (!connection.online)
        throw new TypeError('Failed to fetch dynamically imported module: https://praetorium.gg/assets/SearchResults.js')
      return actual.SearchResults
    },
  }
})

/** Lets the lazy imports settle and React render what they gave it. */
const settle = () =>
  act(async () => {
    for (let tick = 0; tick < 10; tick++) await new Promise((resolve) => setTimeout(resolve, 0))
  })

it('keeps search open with a retry when its results fail to load, and shows them once they do', async () => {
  const rootRoute = createRootRoute({
    component: () => (
      <GlobalSearchProvider>
        <h1>Home</h1>
        <GlobalSearch />
      </GlobalSearchProvider>
    ),
  })
  const router = createRouter({ routeTree: rootRoute, history: createMemoryHistory({ initialEntries: ['/'] }) })
  await router.load()
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  await act(async () => root.render(<RouterProvider router={router} />))

  await act(async () => document.querySelector<HTMLButtonElement>('button[aria-label="Search Praetorium"]')!.click())
  await vi.waitFor(async () => {
    await settle()
    expect(document.body.textContent).toContain('Search could not load')
  })
  expect(document.querySelector('input[role="combobox"]')).not.toBeNull()
  expect(container.querySelector('h1')?.textContent).toBe('Home')

  connection.online = true
  const retry = [...document.querySelectorAll('button')].find((button) => button.textContent === 'Retry')!
  await act(async () => retry.click())
  await vi.waitFor(async () => {
    await settle()
    expect(document.querySelector('[aria-label="Search results"]')).not.toBeNull()
  })
  expect(document.body.textContent).not.toContain('Search could not load')
  await act(async () => root.unmount())
})
