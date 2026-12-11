// @vitest-environment happy-dom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'
import { collectionCountsAsKey, collectionCountsKey, collectionProgressKey, collectionWishesKey } from '../../queries/queryKeys'
import { RosterReadiness } from './RosterReadiness'

vi.mock('@tanstack/react-router', () => ({ Link: () => null }))
const setCollectionWanted = vi.hoisted(() => vi.fn(async () => {}))
vi.mock('../../functions', async (importOriginal) => ({ ...(await importOriginal<object>()), setCollectionWanted }))
// Saved on the device, so the optimistic wishlist stands without a refetch from a server the test has none of.
vi.mock('../../offline/localRuntime', async (importOriginal) => ({ ...(await importOriginal<object>()), localEngine: () => ({}) }))

;(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true

// Players tap the heading or the summary beside it on a phone, not only the small chevron.
it('opens and closes Your collection from its heading and summary', async () => {
  const client = new QueryClient()
  client.setQueryData(collectionCountsKey(), { warriors: 5 })
  client.setQueryData(collectionProgressKey(), {})
  client.setQueryData(collectionWishesKey(), {})
  client.setQueryData(collectionCountsAsKey(), {})
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  await act(async () =>
    root.render(
      <QueryClientProvider client={client}>
        <RosterReadiness units={[{ entryId: 'warriors', name: 'Necron Warriors', models: 10 }]} />
      </QueryClientProvider>,
    ),
  )
  const panel = container.querySelector('[data-roster-readiness]')!
  // The unit's row inside the open, unhidden panel itself: a closing panel drops `data-open` at once, even before it unmounts.
  const unitShown = () =>
    panel.querySelector('[data-slot="collapsible-content"][data-open]:not([hidden]) [data-readiness-unit="Necron Warriors"]') !== null
  // The innermost element that reads just the heading's words, wherever the heading puts them.
  const heading = [...panel.querySelectorAll('h2, h2 *')].findLast((element) => element.textContent === 'Your collection') as HTMLElement
  expect(unitShown()).toBe(false)

  await act(async () => heading.click())
  expect(unitShown()).toBe(true)

  await act(async () => panel.querySelector<HTMLElement>('[data-readiness-summary]')!.click())
  expect(unitShown()).toBe(false)

  await act(async () => root.unmount())
  container.remove()
})

// Wishes are totals, so the one button must raise each short datasheet to its shortfall, never add to it or touch the rest.
it('wishes for every shortfall the wishlist does not already cover', async () => {
  const client = new QueryClient()
  client.setQueryData(collectionCountsKey(), { warriors: 5, scarabs: 3, lord: 1 })
  client.setQueryData(collectionProgressKey(), {})
  client.setQueryData(collectionWishesKey(), { scarabs: 1, lord: 4 })
  client.setQueryData(collectionCountsAsKey(), {})
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  await act(async () =>
    root.render(
      <QueryClientProvider client={client}>
        <RosterReadiness
          units={[
            { entryId: 'warriors', name: 'Necron Warriors', models: 10 },
            { entryId: 'scarabs', name: 'Canoptek Scarab Swarms', models: 6 },
            { entryId: 'lord', name: 'Overlord', models: 1 },
          ]}
        />
      </QueryClientProvider>,
    ),
  )
  await act(async () => container.querySelector<HTMLElement>('[data-readiness-summary]')!.click())
  const button = [...container.querySelectorAll('button')].find((element) => /to wishlist/.test(element.textContent ?? ''))!
  expect(button.textContent).toBe('Add 7 to wishlist')

  await act(async () => button.click())
  await vi.waitFor(() => expect(setCollectionWanted).toHaveBeenCalledTimes(2))
  expect(client.getQueryData(collectionWishesKey())).toEqual({ warriors: 5, scarabs: 3, lord: 4 })

  await act(async () => root.unmount())
  container.remove()
})
