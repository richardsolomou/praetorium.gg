// @vitest-environment happy-dom
import { createMemoryHistory, createRootRoute, createRouter, RouterProvider } from '@tanstack/react-router'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, expect, it, vi } from 'vitest'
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
// chunk fails with an ordinary error instead. Code that downloads still waits for `arrival`, as a slow download does.
const chunk = vi.hoisted(() => ({
  state: 'offline' as 'offline' | 'online' | 'broken',
  arrival: Promise.resolve(),
}))
vi.mock('./SearchResults', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./SearchResults')>()
  const { createElement, use } = await import('react')
  const Arriving = (props: Parameters<typeof actual.SearchResults>[0]) => {
    use(chunk.arrival)
    return createElement(actual.SearchResults, props)
  }
  return {
    get SearchResults() {
      if (chunk.state === 'offline')
        throw new TypeError('Failed to fetch dynamically imported module: https://praetorium.gg/assets/SearchResults.js')
      if (chunk.state === 'broken') throw new Error('SearchResults broke')
      return Arriving
    },
  }
})

/**
 * Lets the dialog open on its timers, every pending import arrive or fail, and React render the outcome. The clock is
 * fake, so nothing waits on real time. Three rounds, because each render can start the next step: the opened dialog
 * asks for the results' code, and results that arrive ask for recent searches' code.
 */
async function settle() {
  for (let round = 0; round < 3; round++) {
    await act(() => vi.runAllTimersAsync())
    await act(() => vi.dynamicImportSettled())
  }
}

const roots: ReturnType<typeof createRoot>[] = []
afterEach(async () => {
  for (const root of roots.splice(0)) await act(async () => root.unmount())
  document.body.replaceChildren()
  chunk.arrival = Promise.resolve()
  vi.useRealTimers()
})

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
  vi.useFakeTimers()
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  roots.push(root)
  await act(async () => root.render(<RouterProvider router={router} />))
  await settle()
  await act(async () => document.querySelector<HTMLButtonElement>('button[aria-label="Search Praetorium"]')!.click())
  await settle()
  return container
}

it('keeps search open with a retry when its results fail to load, and shows them once they do', async () => {
  chunk.state = 'offline'
  const container = await openSearch()
  expect(document.body.textContent).toContain('Search could not load')
  expect(container.querySelector('h1')?.textContent).toBe('Home')

  // A typed page name has a match, but Enter leaves the hidden results alone.
  const input = document.querySelector<HTMLInputElement>('input[role="combobox"]')!
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, 'Factions')
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
  await act(async () => input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })))
  await settle()
  expect(document.body.textContent).toContain('Search could not load')
  expect(input.isConnected).toBe(true)

  // The connection is back but slow: until the results arrive, Enter still has nothing to open.
  let arrive!: () => void
  chunk.arrival = new Promise((resolve) => (arrive = resolve))
  chunk.state = 'online'
  const retry = [...document.querySelectorAll('button')].find((button) => button.textContent === 'Retry')!
  await act(async () => retry.click())
  await settle()
  await act(async () => input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })))
  await settle()
  expect(input.isConnected).toBe(true)

  await act(async () => arrive())
  await settle()
  expect(document.querySelector('[aria-label="Search results"]')).not.toBeNull()
  expect(document.body.textContent).not.toContain('Search could not load')

  // Once the results show, Enter opens the highlighted one again, which closes search.
  await act(async () => input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })))
  await settle()
  expect(input.isConnected).toBe(false)
})

it('leaves any other failure of the results to the page around search', async () => {
  chunk.state = 'broken'
  await openSearch()
  expect(document.body.textContent).toContain('Something went wrong')
  expect(document.body.textContent).not.toContain('Search could not load')
})
