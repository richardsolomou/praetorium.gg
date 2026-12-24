import { QueryClient } from '@tanstack/react-query'
import { expect, it } from 'vitest'
import type { winningList } from '../../functions'
import { setupPriceQuery } from '../../queries'
import { rosterSetupOf } from './rosterDraft'
import { positionedPicks } from './rosterPicks'
import { openedWinningList, seedWinningListPrice } from './winningListRouteData'

const found = {
  list: { name: 'Winner', catalogueId: 'necrons', detachmentIds: ['awakened'], disposition: 'take-and-hold', limit: 2000 },
  units: [{ entryId: 'necron-warriors', models: 10 }],
  text: '',
  price: { points: 90 },
} as unknown as Awaited<ReturnType<typeof winningList>>

it('puts the price where the roster screen asks for it, so the screen opens on the units', () => {
  const client = new QueryClient()
  seedWinningListPrice(client, found)
  const opened = openedWinningList(found)
  const asked = positionedPicks(opened.picks.map((pick, key) => ({ ...pick, key })))
  expect(client.getQueryData(setupPriceQuery(rosterSetupOf(opened), asked, false).queryKey)).toEqual({ points: 90 })
  client.clear()
})

it('leaves the price to the screen where a list came without one', () => {
  const client = new QueryClient()
  seedWinningListPrice(client, { ...found, price: null })
  expect(client.getQueryCache().getAll()).toEqual([])
})
