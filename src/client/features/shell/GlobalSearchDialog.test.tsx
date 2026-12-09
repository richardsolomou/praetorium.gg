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

// The results chunk fails to download, as it does when the connection drops, until the connection comes back. A broken
// chunk fails with an ordinary error instead.
const chunk = vi.hoisted(() => ({ state: 'offline' as 'offline' | 'online' | 'broken' }))
vi.mock('./SearchResults', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./SearchResults')>()
  return {
    get SearchResults() {
      if (chunk.state === 'offline')
        throw new TypeError('Failed to fetch dynamically imported module: https://praetorium.gg/assets/SearchResults.js')
      if (chunk.state === 'broken') throw new Error('SearchResults broke')
      return actual.SearchResults
    },
  }
})

/**
 * Lets every pending import arrive, or fail, and React render the outcome. Twice, because results that arrive render
 * recent searches, whose code starts loading only then.
 */
async function importsSettled() {
  await act(() => vi.dynamicImportSettled())
  await act(() => vi.dynamicImportSettled())
}

/** The home page under a router, with search's button, and search opened from it. */
async function openSearch() {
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
  await importsSettled()
  return { container, root }
}

it('keeps search open with a retry when its results fail to load, and shows them once they do', async () => {
  chunk.state = 'offline'
  const { container, root } = await openSearch()
  expect(document.body.textContent).toContain('Search could not load')
  expect(container.querySelector('h1')?.textContent).toBe('Home')

  // A typed page name has a match, but Enter leaves the hidden results alone.
  const input = document.querySelector<HTMLInputElement>('input[role="combobox"]')!
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, 'Factions')
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
  await act(async () => input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })))
  expect(document.body.textContent).toContain('Search could not load')
  expect(input.isConnected).toBe(true)

  chunk.state = 'online'
  const retry = [...document.querySelectorAll('button')].find((button) => button.textContent === 'Retry')!
  await act(async () => retry.click())
  await importsSettled()
  expect(document.querySelector('[aria-label="Search results"]')).not.toBeNull()
  expect(document.body.textContent).not.toContain('Search could not load')
  await act(async () => root.unmount())
})

it('leaves any other failure of the results to the page around search', async () => {
  chunk.state = 'broken'
  const { root } = await openSearch()
  expect(document.body.textContent).toContain('Something went wrong')
  expect(document.body.textContent).not.toContain('Search could not load')
  await act(async () => root.unmount())
})
