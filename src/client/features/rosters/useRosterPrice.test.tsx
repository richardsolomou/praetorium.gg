// @vitest-environment happy-dom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, useMemo } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'
import { setupPriceQuery } from '../../queries'
import { type KeyedPick, positionedPicks } from './rosterPicks'
import { useRosterPrice } from './useRosterPrice'

// The list's next price never lands, so the builder keeps the last price's units while the list reprices.
vi.mock('../../functions', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../functions')>()),
  priceRoster: () => new Promise(() => {}),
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
