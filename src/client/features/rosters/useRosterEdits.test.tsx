// @vitest-environment happy-dom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { printedTransport } from '../../../core/transport'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'
import { setupPriceQuery, unitBattleDetailsQuery } from '../../queries'
import type { KeyedPick } from './rosterPicks'
import { useRosterEdits } from './useRosterEdits'
import type { useRosterPrice } from './useRosterPrice'

const captureException = vi.hoisted(() => vi.fn())
vi.mock('posthog-js', () => ({ posthog: { capture: vi.fn(), captureException } }))

;(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true

type Price = ReturnType<typeof useRosterPrice>
type Embarks = ReturnType<typeof useRosterEdits>['embarks']

const CATALOGUE = 'space-marines'
const unit = (key: number, entryId: string, models: number, keywords: string[], transport = false) => ({
  key,
  entryId,
  name: entryId,
  points: 80,
  group: transport ? 'transport' : 'battleline',
  keywords,
  toggles: [],
  size: { models, resizable: false },
  attachment: null,
  wargear: [],
  enhancements: [],
  upgrades: [],
  formationOptions: [],
  prebattleRules: [],
  ...(transport ? { transport: true } : {}),
})
const picks: KeyedPick[] = [
  { entryId: 'Intercessors', key: 0 },
  { entryId: 'Rhino', key: 1 },
]

function priceOf(units: ReturnType<typeof unit>[]): Price {
  const priced = { units } as unknown as NonNullable<Price['priced']>
  return {
    priceRequest: setupPriceQuery({ catalogueId: CATALOGUE, detachmentIds: [], disposition: null, limit: 2000 }, picks),
    priced,
    units: priced.units,
    pickUnits: [],
    pricePending: false,
    priceOutOfDate: false,
    pricedPicks: undefined,
    priceLoading: false,
    priceFailed: false,
    retryPrice: () => Promise.reject(new Error('not asked')),
    unitLimits: new Map(),
    limitUnlocks: new Map(),
    listedAs: new Map(),
    firstPicks: new Map(),
    evaluatedPicks: { current: new Map() },
  }
}

function Builder({ price, seen }: { price: Price; seen: (embarks: Embarks) => void }) {
  const { embarks } = useRosterEdits({
    picks,
    setPicks: () => {},
    annotated: picks,
    held: {},
    allocateKey: () => picks.length,
    takenIn: 0,
    catalogueId: CATALOGUE,
    price,
    building: false,
    editable: false,
    locked: false,
    setSelected: () => {},
  })
  seen(embarks)
  return null
}

it('waits for a price that names only these picks before judging embarks', () => {
  const client = new QueryClient()
  client.setQueryData(
    unitBattleDetailsQuery(
      CATALOGUE,
      picks.map((pick) => pick.entryId),
    ).queryKey,
    [{ entryId: 'Rhino', transportCapacity: printedTransport('This model has a transport capacity of 10 INFANTRY models.')! }],
  )
  const crashes: unknown[] = []
  const root = createRoot(document.createElement('div'), { onUncaughtError: (error) => crashes.push(error) })
  let embarks: Embarks = null
  const seen = (shown: Embarks) => {
    embarks = shown
  }
  const draw = (price: Price) =>
    act(() =>
      root.render(
        <QueryClientProvider client={client}>
          <Builder price={price} seen={seen} />
        </QueryClientProvider>,
      ),
    )

  // Another list's answer, as a response cache keyed by address alone can serve: its Rhino stands at a place these picks lack.
  draw(priceOf([unit(0, 'Intercessors', 5, ['Infantry']), unit(1, 'Scouts', 5, ['Infantry']), unit(2, 'Rhino', 1, ['Vehicle'], true)]))
  expect(crashes).toEqual([])
  expect(embarks).toBeNull()
  expect(captureException).toHaveBeenCalledTimes(1)

  draw(priceOf([unit(0, 'Intercessors', 5, ['Infantry']), unit(1, 'Rhino', 1, ['Vehicle'], true)]))
  expect(crashes).toEqual([])
  expect((embarks as Embarks)?.get(0)?.canBoard).toEqual([
    { passenger: 0, transport: 1, name: 'Rhino', detail: '0/10 models', reason: null },
  ])
  expect(captureException).toHaveBeenCalledTimes(1)
  act(() => root.unmount())
})

// While the list reprices, the hook tells the editor which pick each kept unit was priced from: a unit built from this
// very `vs`, which VS Data here can't read, saves a loadout edit as catalogue choices rather than keeping the `vs`.
it('drops an unread `vs` from a loadout edit while the list reprices, its unit priced from the pick as it stands', () => {
  const vs = { models: { 'castellum-stronghold': 1 }, options: { 'castellum-stronghold-weapons': { 'twin-icarus-missiles': 1 } } }
  let held: KeyedPick[] = [{ key: 0, entryId: 'stronghold', catalogueId: 'imperium', vs }]
  const stronghold = {
    size: { models: 1, min: 1, max: 1 },
    toggles: [],
    choices: [
      {
        key: 'weapons',
        options: [
          { id: 'missiles', count: 1 },
          { id: 'battle-cannon', count: 0 },
        ],
      },
    ],
  }
  const price: Price = {
    ...priceOf([]),
    pickUnits: [stronghold] as unknown as Price['pickUnits'],
    pricePending: true,
    pricedPicks: [{ entryId: 'stronghold', catalogueId: 'imperium', vs }],
  }
  type Edit = ReturnType<typeof useRosterEdits>['edit']
  const shown: { edit?: Edit } = {}
  function Editor({ seen }: { seen: (edit: Edit) => void }) {
    const { edit } = useRosterEdits({
      picks: held,
      setPicks: (update) => (held = typeof update === 'function' ? update(held) : update),
      annotated: held,
      held: {},
      allocateKey: () => 1,
      takenIn: 0,
      catalogueId: 'imperium',
      price,
      building: true,
      editable: true,
      locked: false,
      setSelected: () => {},
    })
    seen(edit)
    return null
  }
  const root = createRoot(document.createElement('div'))
  act(() =>
    root.render(
      <QueryClientProvider client={new QueryClient()}>
        <Editor seen={(edit) => (shown.edit = edit)} />
      </QueryClientProvider>,
    ),
  )

  act(() => shown.edit?.choose(0, 'weapons', 'battle-cannon'))
  expect(held).toEqual([{ key: 0, entryId: 'stronghold', catalogueId: 'imperium', choices: { weapons: 'battle-cannon' } }])
  act(() => root.unmount())
})
