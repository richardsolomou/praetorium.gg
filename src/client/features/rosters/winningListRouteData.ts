import type { QueryClient } from '@tanstack/react-query'
import type { winningList } from '../../functions'
import { factionQuery, setupPriceQuery } from '../../queries'
import { normalisePicks } from './rosterPicks'

type Found = Awaited<ReturnType<typeof winningList>>

/** A tournament list as the roster screen opens it, which its price is also asked for by. */
export const openedWinningList = ({ list, units }: Found) => ({
  id: '',
  name: list.name,
  catalogueId: list.catalogueId,
  detachmentIds: list.detachmentIds,
  disposition: list.disposition,
  limit: list.limit,
  pointsBudget: null,
  picks: units,
  waivedRules: [],
  visibility: 'private' as const,
  source: 'editable' as const,
})

/**
 * Puts the price a list came with where the roster screen asks for it, so the screen opens on the list's units rather than
 * an outline of them. A list read from an older release has none, and the screen asks for its own.
 */
export function seedWinningListPrice(queryClient: QueryClient, found: Found) {
  const opened = openedWinningList(found)
  const { queryKey } = setupPriceQuery(opened, normalisePicks(opened.picks))
  if (found.price && queryClient.getQueryData(queryKey) === undefined) queryClient.setQueryData(queryKey, found.price)
}

/** The army of a list a page is sent with, which its units and heading are drawn from; null where it can't be read. */
export const loadWinningListFaction = (queryClient: QueryClient, { list }: Found) =>
  queryClient.query({ ...factionQuery(list.catalogueId), staleTime: 'static' }).catch(() => null)
