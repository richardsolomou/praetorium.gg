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

/** The builder drawing a list, with the client's own answers to its prices. */
function builder(client: QueryClient) {
  const root = createRoot(document.createElement('div'))
  let price: Price | null = null
  return {
    price: () => price,
    draw: (picks: KeyedPick[]) =>
      act(async () =>
        root.render(
          <QueryClientProvider client={client}>
            <Builder picks={picks} seen={(shown) => (price = shown)} />
          </QueryClientProvider>,
        ),
      ),
    /** Waits until the request's answer, or its failure, lands. */
    answered: async (done: (latest: Price | null) => boolean) => {
      for (let wait = 0; wait < 20 && !done(price); wait++) await act(() => new Promise((resolve) => setTimeout(resolve, 0)))
    },
    unmount: () => act(() => root.unmount()),
  }
}

const catalogued: KeyedPick[] = [
  { key: 0, entryId: 'stronghold', catalogueId: 'imperium' },
  { key: 1, entryId: 'stronghold', catalogueId: 'imperium' },
]
// Another datasheet, so no kept card stands in for it.
const added: KeyedPick = { key: 2, entryId: 'bastion', catalogueId: 'imperium' }
// As the app's client runs its queries, which leaves a query asking again on reconnecting only where it says so.
const appClient = () => new QueryClient({ defaultOptions: { queries: { retry: false, networkMode: 'always' } } })
/** Has the client hold a price for these two picks. */
const hold = (client: QueryClient, priced: KeyedPick[]) =>
  client.setQueryData(setupPriceQuery(setup, positionedPicks(priced), true).queryKey, { units: [unit(0), unit(1)] } as never)

it('names the pick each kept unit was priced from while the list reprices', async () => {
  // A catalogue pick, then one with a `vs` this device's VS Data may not read.
  const priced: KeyedPick[] = [catalogued[0]!, { ...catalogued[1]!, vs }]
  const client = new QueryClient()
  hold(client, priced)
  const { draw, price, unmount } = builder(client)

  await draw(priced)
  const settled = price()
  // A reselect gives the first pick a `vs`; its kept unit is still the one built from its catalogue choices.
  await draw([{ ...priced[0]!, vs }, priced[1]!])
  const repricing = price()

  expect({
    settled: settled?.pricedPicks,
    repricing: { pending: repricing?.pricePending, units: repricing?.units.length, pricedPicks: repricing?.pricedPicks },
  }).toEqual({
    settled: undefined,
    repricing: { pending: true, units: 2, pricedPicks: positionedPicks(priced) },
  })
  unmount()
})

it('keeps the last units with the total marked out of date when the price fails, and prices again on reconnecting', async () => {
  const client = appClient()
  hold(client, catalogued)
  const { draw, price, answered, unmount } = builder(client)
  const shown = () => ({ units: price()?.units.length, pending: price()?.pricePending, outOfDate: price()?.priceOutOfDate })

  await draw(catalogued)
  // Offline, before the rules download, the device can't price the list it was just given a unit in.
  mocks.price.mockRejectedValueOnce(new Error('Download this army for offline use first.'))
  await draw([...catalogued, added])
  await answered((latest) => Boolean(latest?.priceFailed))
  const failed = shown()
  mocks.price.mockResolvedValueOnce({ units: [unit(0), unit(1), unit(2)] })
  // Only the browser's event: a builder opened offline may never have told React Query it was offline.
  await act(async () => {
    window.dispatchEvent(new Event('online'))
  })
  await answered((latest) => latest?.pricePending === false)
  expect({ failed, reconnected: shown() }).toEqual({
    failed: { units: 2, pending: true, outOfDate: true },
    reconnected: { units: 3, pending: false, outOfDate: false },
  })
  unmount()
})

it('treats a price the service answers with nothing as failed, keeping the last units, or none where none were priced', async () => {
  const client = appClient()
  hold(client, catalogued)
  const last = builder(client)
  await last.draw(catalogued)
  // As when the service holds no catalogue for the army: the request succeeds with no price.
  mocks.price.mockResolvedValueOnce(null)
  await last.draw([...catalogued, added])
  await last.answered((latest) => latest?.priceOutOfDate === true)
  const kept = { units: last.price()?.units.length, outOfDate: last.price()?.priceOutOfDate, failed: last.price()?.priceFailed }
  last.unmount()
  // A list opened with no price of its own to fall back on.
  const fresh = builder(appClient())
  mocks.price.mockResolvedValueOnce(null)
  await fresh.draw(catalogued)
  await fresh.answered((latest) => latest?.priced === null)
  const never = { priced: fresh.price()?.priced, outOfDate: fresh.price()?.priceOutOfDate, failed: fresh.price()?.priceFailed }
  expect({ kept, never }).toEqual({
    kept: { units: 2, outOfDate: true, failed: true },
    never: { priced: null, outOfDate: false, failed: true },
  })
  fresh.unmount()
})
