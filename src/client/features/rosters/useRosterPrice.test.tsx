// @vitest-environment happy-dom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, useMemo } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'
import { setupPriceQuery } from '../../queries'
import { type KeyedPick, positionedPicks } from './rosterPicks'
import { useRosterPrice } from './useRosterPrice'

// Unless a test answers it, the list's next price never lands, so the builder keeps the last price's units while it reprices.
const mocks = vi.hoisted(() => ({ price: vi.fn(() => new Promise(() => {})) }))
vi.mock('../../functions', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../functions')>()),
  priceRoster: mocks.price,
}))

;(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true

type Price = ReturnType<typeof useRosterPrice>

const setup = { catalogueId: 'imperium', detachmentIds: [], disposition: null, limit: 2000 }
const vs = { models: { 'castellum-stronghold': 1 }, options: { 'castellum-stronghold-weapons': { 'twin-icarus-missiles': 1 } } }
const unit = (key: number) => ({ key, entryId: 'stronghold', toggles: [], choices: [], size: { models: 1, min: 1, max: 1 } })

function Builder({ picks, seen }: { picks: KeyedPick[]; seen: (price: Price) => void }) {
  const positioned = useMemo(() => positionedPicks(picks), [picks])
  seen(useRosterPrice({ setup, picks, positioned, editable: true, frozen: false, selected: null, setPicks: () => {} }))
  return null
}

it('names the pick each kept unit was priced from while the list reprices', () => {
  // A catalogue pick, then one with a `vs` this device's VS Data may not read.
  const priced: KeyedPick[] = [
    { key: 0, entryId: 'stronghold', catalogueId: 'imperium' },
    { key: 1, entryId: 'stronghold', catalogueId: 'imperium', vs },
  ]
  const client = new QueryClient()
  client.setQueryData(setupPriceQuery(setup, positionedPicks(priced), true).queryKey, { units: [unit(0), unit(1)] } as never)
  const root = createRoot(document.createElement('div'))
  let price: Price | null = null
  const draw = (picks: KeyedPick[]) =>
    act(() =>
      root.render(
        <QueryClientProvider client={client}>
          <Builder picks={picks} seen={(shown) => (price = shown)} />
        </QueryClientProvider>,
      ),
    )

  draw(priced)
  const settled = price as Price | null
  // A reselect gives the first pick a `vs`; its kept unit is still the one built from its catalogue choices.
  draw([{ ...priced[0]!, vs }, priced[1]!])
  const repricing = price as Price | null

  expect({
    settled: settled?.pricedPicks,
    repricing: { pending: repricing?.pricePending, units: repricing?.units.length, pricedPicks: repricing?.pricedPicks },
  }).toEqual({
    settled: undefined,
    repricing: { pending: true, units: 2, pricedPicks: positionedPicks(priced) },
  })
  act(() => root.unmount())
})

it('keeps the last units with the total marked out of date when the price fails, and prices again on reconnecting', async () => {
  const priced: KeyedPick[] = [
    { key: 0, entryId: 'stronghold', catalogueId: 'imperium' },
    { key: 1, entryId: 'stronghold', catalogueId: 'imperium' },
  ]
  // As the app's client runs its queries, which leaves a query asking again on reconnecting only where it says so.
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, networkMode: 'always' } } })
  client.setQueryData(setupPriceQuery(setup, positionedPicks(priced), true).queryKey, { units: [unit(0), unit(1)] } as never)
  const root = createRoot(document.createElement('div'))
  let price: Price | null = null
  const draw = (picks: KeyedPick[]) =>
    act(async () =>
      root.render(
        <QueryClientProvider client={client}>
          <Builder picks={picks} seen={(shown) => (price = shown)} />
        </QueryClientProvider>,
      ),
    )
  const shown = () => ({ units: price?.units.length, pending: price?.pricePending, outOfDate: price?.priceOutOfDate })
  // Until the request's answer, or its failure, lands.
  const answered = async (done: () => boolean) => {
    for (let wait = 0; wait < 20 && !done(); wait++) await act(() => new Promise((resolve) => setTimeout(resolve, 0)))
  }

  await draw(priced)
  // Offline, before the rules download, the device can't price the list it was just given a unit in.
  mocks.price.mockRejectedValueOnce(new Error('Download this army for offline use first.'))
  // Another datasheet, so no kept card stands in for it.
  await draw([...priced, { key: 2, entryId: 'bastion', catalogueId: 'imperium' }])
  await answered(() => Boolean(price?.priceFailed))
  const failed = shown()
  mocks.price.mockResolvedValueOnce({ units: [unit(0), unit(1), unit(2)] })
  // Only the browser's event: a builder opened offline may never have told React Query it was offline.
  await act(async () => {
    window.dispatchEvent(new Event('online'))
  })
  await answered(() => price?.pricePending === false)
  expect({ failed, reconnected: shown() }).toEqual({
    failed: { units: 2, pending: true, outOfDate: true },
    reconnected: { units: 3, pending: false, outOfDate: false },
  })
  act(() => root.unmount())
})

it('treats a price the service answers with nothing as failed, keeping the last units, or none where none were priced', async () => {
  const priced: KeyedPick[] = [
    { key: 0, entryId: 'stronghold', catalogueId: 'imperium' },
    { key: 1, entryId: 'stronghold', catalogueId: 'imperium' },
  ]
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, networkMode: 'always' } } })
  client.setQueryData(setupPriceQuery(setup, positionedPicks(priced), true).queryKey, { units: [unit(0), unit(1)] } as never)
  const root = createRoot(document.createElement('div'))
  let price: Price | null = null
  const draw = (picks: KeyedPick[]) =>
    act(async () =>
      root.render(
        <QueryClientProvider client={client}>
          <Builder picks={picks} seen={(shown) => (price = shown)} />
        </QueryClientProvider>,
      ),
    )
  const answered = async (done: () => boolean) => {
    for (let wait = 0; wait < 20 && !done(); wait++) await act(() => new Promise((resolve) => setTimeout(resolve, 0)))
  }

  await draw(priced)
  // As when the service holds no catalogue for the army: the request succeeds with no price.
  mocks.price.mockResolvedValueOnce(null)
  await draw([...priced, { key: 2, entryId: 'bastion', catalogueId: 'imperium' }])
  await answered(() => price?.priceOutOfDate === true)
  // Read through a function: after the awaits the type checker would narrow price to its starting null.
  const latest = () => price
  const kept = { units: latest()?.units.length, outOfDate: latest()?.priceOutOfDate, failed: latest()?.priceFailed }
  act(() => root.unmount())
  // A list opened with no price of its own to fall back on.
  const fresh = createRoot(document.createElement('div'))
  mocks.price.mockResolvedValueOnce(null)
  await act(async () =>
    fresh.render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false, networkMode: 'always' } } })}>
        <Builder picks={priced} seen={(shown) => (price = shown)} />
      </QueryClientProvider>,
    ),
  )
  await answered(() => price?.priced === null)
  expect({ kept, never: { priced: latest()?.priced, outOfDate: latest()?.priceOutOfDate, failed: latest()?.priceFailed } }).toEqual({
    kept: { units: 2, outOfDate: true, failed: true },
    never: { priced: null, outOfDate: false, failed: true },
  })
  act(() => fresh.unmount())
})
