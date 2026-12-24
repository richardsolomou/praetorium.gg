import { QueryClient } from '@tanstack/react-query'
import { afterEach, expect, it, vi } from 'vitest'
import * as functions from '../../../server/functions'
import type { winningList } from '../../functions'
import { factionQuery, setupPriceQuery } from '../../queries'
import { positionedPicks } from './rosterPicks'
import { loadWinningListUnits, openedWinningList } from './winningListRouteData'

const found = {
  list: { name: 'Winner', catalogueId: 'necrons', detachmentIds: ['awakened'], disposition: 'take-and-hold', limit: 2000 },
  units: [{ entryId: 'necron-warriors', models: 10 }],
  text: '',
} as unknown as Awaited<ReturnType<typeof winningList>>
const client = new QueryClient()
afterEach(() => {
  client.clear()
  vi.restoreAllMocks()
})

it('puts the price where the roster screen asks for it, so the page draws the units it was sent', async () => {
  vi.spyOn(functions, 'priceRoster').mockResolvedValue({ points: 90 } as never)
  vi.spyOn(functions, 'faction').mockResolvedValue({ id: 'necrons' } as never)
  expect(await loadWinningListUnits(client, found)).toMatchObject({ id: 'necrons' })
  const opened = openedWinningList(found)
  const asked = positionedPicks(opened.picks.map((pick, key) => ({ ...pick, key })))
  expect(client.getQueryData(setupPriceQuery(opened, asked, false).queryKey)).toEqual({ points: 90 })
  expect(client.getQueryData(factionQuery('necrons').queryKey)).toMatchObject({ id: 'necrons' })
})

it('still sends the page when the units cannot be read', async () => {
  vi.spyOn(functions, 'priceRoster').mockRejectedValue(new Error('no price'))
  vi.spyOn(functions, 'faction').mockRejectedValue(new Error('no faction'))
  expect(await loadWinningListUnits(client, found)).toBeNull()
})
